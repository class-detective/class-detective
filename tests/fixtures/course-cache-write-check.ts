import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '../../lib/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { courseSnapshotStore } from '../../lib/courseSnapshotStore';
import { COURSE_CACHE_WRITE_COOLDOWN_MS, loadWithFallback } from '../../lib/courseSnapshot';
import { getTestDatabaseUrls } from './database';

async function main() {
  const baseURL = process.argv[2];
  if (!baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname)) {
    throw new Error('Test database writes require a local test server.');
  }
  const { pooled } = getTestDatabaseUrls();
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: pooled }) });
  const key = `sections:v1:209930:MAN:CACHETEST-${randomUUID()}`;
  const partialKey = `${key}-partial`;
  const makeStore = () => courseSnapshotStore((value): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string'), () => prisma);
  try {
    const store = makeStore();
    const completeDate = new Date(Date.now() - COURSE_CACHE_WRITE_COOLDOWN_MS - 60000);
    assert.equal(await store.write(key, { data: ['complete'], complete: true, fetchedAt: completeDate }), true);
    assert.equal(await store.write(key, { data: ['partial'], complete: false, fetchedAt: new Date(completeDate.getTime() + 60000) }), false);
    assert.equal(await store.write(key, { data: ['older'], complete: true, fetchedAt: new Date(completeDate.getTime() - 60000) }), false);
    assert.equal(await store.write(key, { data: [], complete: true, fetchedAt: new Date() }), false);
    assert.equal(await makeStore().write(key, { data: ['too soon'], complete: true, fetchedAt: new Date(completeDate.getTime() + COURSE_CACHE_WRITE_COOLDOWN_MS - 1) }), false);
    const empty = await loadWithFallback(key, async () => ({ data: [], complete: true }), makeStore());
    assert.deepEqual(empty.data, ['complete']);
    assert.equal(empty.cachedAt, completeDate.toISOString());
    const malformed = await loadWithFallback(key, async () => ({ data: ['malformed'], complete: false, cacheable: false }), makeStore());
    assert.deepEqual(malformed.data, ['complete']);
    assert.equal(malformed.cachedAt, completeDate.toISOString());
    const outage = async () => { throw new Error('UH unavailable'); };
    assert.deepEqual(await loadWithFallback(key, outage, makeStore()), {
      data: ['complete'], cachedAt: completeDate.toISOString(), complete: true, persisted: true,
    });
    const recovered = await loadWithFallback(key, async () => ({ data: ['recovered'], complete: true }), makeStore());
    assert.equal(recovered.persisted, true);
    assert.equal(recovered.cachedAt, null);
    const refreshed = await makeStore().read(key);
    assert.deepEqual(refreshed?.data, ['recovered']);
    assert.ok(refreshed);
    const withinCooldown = await loadWithFallback(key, async () => ({ data: ['new live data'], complete: true }), makeStore());
    assert.deepEqual(withinCooldown, { data: ['new live data'], complete: true, cachedAt: null, persisted: false, retained: true });
    assert.deepEqual(await makeStore().read(key), refreshed);
    assert.equal((await loadWithFallback(key, outage, makeStore())).cachedAt, refreshed.fetchedAt.toISOString());

    const partialDate = new Date(Date.now() - COURSE_CACHE_WRITE_COOLDOWN_MS * 2 - 60000);
    assert.equal(await makeStore().write(partialKey, { data: ['partial'], complete: false, fetchedAt: partialDate }), true);
    assert.equal(await makeStore().write(partialKey, { data: ['too soon'], complete: false, fetchedAt: new Date(partialDate.getTime() + 1) }), false);
    const boundary = new Date(partialDate.getTime() + COURSE_CACHE_WRITE_COOLDOWN_MS);
    assert.equal(await makeStore().write(partialKey, { data: ['refreshed partial'], complete: false, fetchedAt: boundary }), true);
    const upgradedAt = new Date(boundary.getTime() + 1);
    assert.equal(await makeStore().write(partialKey, { data: ['upgraded'], complete: true, fetchedAt: upgradedAt }), true);
    const nextRefresh = new Date(upgradedAt.getTime() + COURSE_CACHE_WRITE_COOLDOWN_MS);
    const results = await Promise.all(['concurrent A', 'concurrent B'].map((data) => makeStore().write(partialKey, { data: [data], complete: true, fetchedAt: nextRefresh })));
    assert.equal(results.filter(Boolean).length, 1);
    const final = await makeStore().read(partialKey);
    assert.equal(final?.fetchedAt.toISOString(), nextRefresh.toISOString());
    assert.deepEqual(final?.data, [results[0] ? 'concurrent A' : 'concurrent B']);
    assert.equal(await makeStore().write(partialKey, { data: ['later partial'], complete: false, fetchedAt: new Date(nextRefresh.getTime() + COURSE_CACHE_WRITE_COOLDOWN_MS) }), false);
  } finally {
    try {
      await prisma.$executeRaw`DELETE FROM "CourseDataSnapshot" WHERE "key" IN (${key}, ${partialKey})`;
    } finally {
      await prisma.$disconnect();
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
