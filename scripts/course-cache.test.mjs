import assert from "node:assert/strict";
import { test, after } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const out = mkdtempSync(join(tmpdir(), "class-detective-course-cache-"));
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("typescript/bin/tsc")), "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs", "--typeRoots", dirname(dirname(fileURLToPath(import.meta.resolve("@types/node/package.json")))), "--rootDir", root, "--outDir", out, ...["lib/courseSnapshot.ts", "lib/courseQuery.ts"].map((file) => join(root, file))], { stdio: "inherit" });
const { COURSE_CACHE_WRITE_COOLDOWN_MS, loadWithFallback, withoutEnrollment, snapshotHeaders, cachedAtFromHeaders } = (await import(pathToFileURL(join(out, "lib/courseSnapshot.js")).href)).default;
const { sectionSnapshotKey, subjectSnapshotKey, isCourseQuery } = (await import(pathToFileURL(join(out, "lib/courseQuery.js")).href)).default;

const key = sectionSnapshotKey({ termCode: "202730", campusCode: "MAN", subjectCode: "ICS" });
const failure = async () => { throw new Error("UH unavailable"); };
const live = (data, complete = true) => async () => ({ data, complete });
function store(rows = new Map()) {
  return {
    read: async (key) => rows.get(key) ?? null,
    write: async (key, snapshot) => {
      const old = rows.get(key);
      if (!snapshot.data.length) return false;
      if (!old || (snapshot.complete && !old.complete) || (snapshot.complete === old.complete && snapshot.fetchedAt.getTime() - old.fetchedAt.getTime() >= COURSE_CACHE_WRITE_COOLDOWN_MS)) {
        rows.set(key, snapshot);
        return true;
      }
      return false;
    },
  };
}

test("successful course retrieval persists data and marks response live", async () => {
  const cache = store();
  const result = await loadWithFallback(key, live(["ICS 314"]), cache);
  assert.deepEqual(result, { data: ["ICS 314"], complete: true, cachedAt: null, persisted: true });
  assert.ok((await cache.read(key)).fetchedAt instanceof Date);
  assert.equal(snapshotHeaders(result)["X-Course-Data-Source"], "live");
});

test("a new service instance can fall back to persistent data when UH is unavailable", async () => {
  const rows = new Map();
  await loadWithFallback(key, live(["ICS 314"]), store(rows));
  const result = await loadWithFallback(key, failure, store(rows));
  assert.deepEqual(result.data, ["ICS 314"]);
  assert.equal(result.cachedAt, rows.get(key).fetchedAt.toISOString());
  assert.equal(cachedAtFromHeaders(new Headers(snapshotHeaders(result))), result.cachedAt);
});

test("cache miss fails instead of pretending no courses exist", async () => {
  await assert.rejects(loadWithFallback(key, failure, store()), /UH unavailable/);
});

test("partial live data does not replace a complete snapshot", async () => {
  const cache = store();
  await loadWithFallback(key, live(["complete"]), cache);
  const original = await cache.read(key);
  const partial = await loadWithFallback(key, live(["partial"], false), cache);
  assert.deepEqual(partial.data, ["partial"]);
  assert.equal(partial.cachedAt, null);
  assert.equal(partial.complete, false);
  assert.equal(partial.persisted, false);
  assert.equal(snapshotHeaders(partial)["X-Course-Cache-Status"], "retained");
  assert.equal(await cache.read(key), original);
  assert.deepEqual((await loadWithFallback(key, failure, cache)).data, ["complete"]);
});

test("partial snapshots are available on a cold cache and replaced by recovered complete data", async () => {
  const cache = store();
  await loadWithFallback(key, live(["partial"], false), cache);
  assert.equal((await loadWithFallback(key, failure, cache)).complete, false);
  await loadWithFallback(key, live(["recovered"]), cache);
  assert.deepEqual((await loadWithFallback(key, failure, cache)).data, ["recovered"]);
});

test("a database write failure does not interrupt a successful live response", async () => {
  const cache = { ...store(), write: async () => { throw new Error("database unavailable"); } };
  const result = await loadWithFallback(key, live(["live"]), cache);
  assert.equal(result.persisted, false);
  assert.deepEqual(result.data, ["live"]);
  assert.equal(snapshotHeaders(result)["X-Course-Cache-Status"], "unavailable");
});

test("database read failure does not hide the original upstream error", async () => {
  const cache = { ...store(), read: async () => { throw new Error("database unavailable"); } };
  await assert.rejects(loadWithFallback(key, failure, cache), /UH unavailable/);
});

test("snapshots are isolated by term, campus, subject and data type", async () => {
  const cache = store();
  await loadWithFallback(key, live(["ICS 314"]), cache);
  for (const other of ["sections:v1:202710:MAN:ICS", "sections:v1:202730:HIL:ICS", "sections:v1:202730:MAN:MATH", subjectSnapshotKey("202730", "MAN")]) {
    await assert.rejects(loadWithFallback(other, failure, cache), /UH unavailable/);
  }
});

test("cached enrollment is hidden without modifying the stored data", () => {
  const original = [{ crn: "1", seatsAvailable: 3, enrollment: 17, maximumEnrollment: 20, waitlistAvailable: 2, waitlistCount: 0 }];
  assert.deepEqual(withoutEnrollment(original), [{ crn: "1", seatsAvailable: null, enrollment: null, maximumEnrollment: null, waitlistAvailable: null, waitlistCount: null }]);
  assert.equal(original[0].seatsAvailable, 3);
});

test("valid query includes extension terms while invalid cache keys are rejected", () => {
  assert.ok(isCourseQuery({ termCode: "202733", campusCode: "MAN", subjectCode: "ICS" }));
  assert.ok(!isCourseQuery({ termCode: "202730", campusCode: "BAD", subjectCode: "ICS" }));
  assert.ok(!isCourseQuery({ termCode: "202730", campusCode: "MAN", subjectCode: "../../ICS" }));
  assert.ok(!isCourseQuery({ termCode: "2027", campusCode: "MAN", subjectCode: "ICS" }));
});

test("cached metadata is not inferred from invalid or live headers", () => {
  assert.equal(cachedAtFromHeaders(new Headers({ "X-Course-Cached-At": "2026-12-09T18:00:00Z" })), null);
  assert.equal(cachedAtFromHeaders(new Headers({ "X-Course-Data-Source": "cached", "X-Course-Cached-At": "invalid" })), null);
});

test("a response missing essential catalog data is not written to the cache", async () => {
  const cache = store();
  await loadWithFallback(key, live(["complete"]), cache);
  const result = await loadWithFallback(key, async () => ({ data: ["incomplete"], complete: false, cacheable: false }), cache);
  assert.equal(result.persisted, true);
  assert.deepEqual(result.data, ["complete"]);
  assert.equal(result.cachedAt, (await cache.read(key)).fetchedAt.toISOString());
  assert.deepEqual((await loadWithFallback(key, failure, cache)).data, ["complete"]);
});

test("a deliberately skipped cache write is not reported as saved", async () => {
  const cache = { ...store(), write: async () => false };
  const result = await loadWithFallback(key, live([]), cache);
  assert.equal(result.persisted, false);
  assert.deepEqual(result.data, []);
});


test("empty successful responses cannot erase nonempty course or department snapshots", async () => {
  for (const cacheKey of [key, subjectSnapshotKey("202730", "MAN")]) {
    const cache = store();
    await loadWithFallback(cacheKey, live(["original"]), cache);
    const original = await cache.read(cacheKey);
    const result = await loadWithFallback(cacheKey, live([]), cache);
    assert.deepEqual(result.data, original.data);
    assert.equal(result.cachedAt, original.fetchedAt.toISOString());
    assert.equal(await cache.read(cacheKey), original);
    assert.equal(snapshotHeaders(result)["X-Course-Cache-Status"], "retained");
  }
});

test("empty response on a cold cache remains live and is not persisted", async () => {
  const cache = store();
  const result = await loadWithFallback(key, live([]), cache);
  assert.deepEqual(result, { data: [], complete: true, cachedAt: null, persisted: false });
  assert.equal(await cache.read(key), null);
});

test("a legacy empty snapshot cannot turn an outage into a successful empty search", async () => {
  const rows = new Map([[key, { data: [], complete: true, fetchedAt: new Date() }]]);
  await assert.rejects(loadWithFallback(key, failure, store(rows)), /UH unavailable/);
});

test("incomplete live data without a complete cache is not saved", async () => {
  const cache = store();
  const result = await loadWithFallback(key, async () => ({ data: ["incomplete"], complete: false, cacheable: false }), cache);
  assert.equal(result.cachedAt, null);
  assert.equal(result.complete, false);
  assert.equal(result.persisted, false);
  assert.equal(await cache.read(key), null);
});

test("a rejected nonempty write without a readable snapshot is not reported as retained", async () => {
  const cache = { ...store(), write: async () => false };
  const result = await loadWithFallback(key, live(["live"]), cache);
  assert.equal(snapshotHeaders(result)["X-Course-Cache-Status"], "unavailable");
});


test("a live response within the write cooldown remains live without refreshing the snapshot", async () => {
  const cache = store();
  await loadWithFallback(key, live(["original"]), cache);
  const original = await cache.read(key);
  const result = await loadWithFallback(key, live(["new live data"]), cache);
  assert.deepEqual(result, { data: ["new live data"], cachedAt: null, complete: true, persisted: false, retained: true });
  assert.equal(snapshotHeaders(result)["X-Course-Data-Source"], "live");
  assert.equal(snapshotHeaders(result)["X-Course-Cache-Status"], "retained");
  assert.deepEqual(await cache.read(key), original);
  assert.equal((await loadWithFallback(key, failure, cache)).cachedAt, original.fetchedAt.toISOString());
});

test("equal-completeness snapshots may refresh at exactly fifteen minutes", async () => {
  for (const complete of [true, false]) {
    const cache = store();
    const fetchedAt = new Date("2026-12-09T18:00:00Z");
    assert.equal(await cache.write(key, { data: ["original"], complete, fetchedAt }), true);
    assert.equal(await cache.write(key, { data: ["too soon"], complete, fetchedAt: new Date(fetchedAt.getTime() + COURSE_CACHE_WRITE_COOLDOWN_MS - 1) }), false);
    assert.equal(await cache.write(key, { data: ["refreshed"], complete, fetchedAt: new Date(fetchedAt.getTime() + COURSE_CACHE_WRITE_COOLDOWN_MS) }), true);
    assert.deepEqual((await cache.read(key)).data, ["refreshed"]);
  }
});

test("complete snapshots bypass the cooldown when upgrading partial data", async () => {
  const cache = store();
  const fetchedAt = new Date();
  assert.equal(await cache.write(key, { data: ["partial"], complete: false, fetchedAt }), true);
  assert.equal(await cache.write(key, { data: ["complete"], complete: true, fetchedAt: new Date(fetchedAt.getTime() + 1) }), true);
  assert.equal(await cache.write(key, { data: ["later partial"], complete: false, fetchedAt: new Date(fetchedAt.getTime() + COURSE_CACHE_WRITE_COOLDOWN_MS * 2) }), false);
  assert.deepEqual((await cache.read(key)).data, ["complete"]);
});

test("write cooldown applies separately to each course or subject snapshot key", async () => {
  const cache = store();
  await loadWithFallback(key, live(["ICS"]), cache);
  for (const other of [sectionSnapshotKey({ termCode: "202730", campusCode: "MAN", subjectCode: "MATH" }), subjectSnapshotKey("202730", "MAN")]) {
    assert.equal((await loadWithFallback(other, live(["different key"]), cache)).persisted, true);
  }
});

test("department fallback prefers a complete cached list to partial live crosslist data", async () => {
  const cacheKey = subjectSnapshotKey("202730", "MAN");
  const cache = store();
  const options = { preferCompleteCache: true };
  await loadWithFallback(cacheKey, live(["ICS", "VIET"]), cache, options);
  const original = await cache.read(cacheKey);
  const result = await loadWithFallback(cacheKey, live(["ICS"], false), cache, options);
  assert.deepEqual(result, { data: ["ICS", "VIET"], complete: true, cachedAt: original.fetchedAt.toISOString(), persisted: true });
  assert.equal(snapshotHeaders(result)["X-Course-Data-Source"], "cached");
  assert.equal(await cache.read(cacheKey), original);
  const recovered = await loadWithFallback(cacheKey, live(["ICS", "MATH", "VIET"]), cache, options);
  assert.equal(recovered.cachedAt, null);
  assert.deepEqual(recovered.data, ["ICS", "MATH", "VIET"]);
});

test("department fallback remains usable on cold and partial caches", async () => {
  const cacheKey = subjectSnapshotKey("202730", "MAN");
  const cache = store();
  const options = { preferCompleteCache: true };
  const first = await loadWithFallback(cacheKey, live(["ICS"], false), cache, options);
  assert.deepEqual(first, { data: ["ICS"], complete: false, cachedAt: null, persisted: true });
  const next = await loadWithFallback(cacheKey, live(["ICS", "MATH"], false), cache, options);
  assert.equal(next.cachedAt, null);
  assert.deepEqual(next.data, ["ICS", "MATH"]);
  assert.equal(next.complete, false);
  assert.deepEqual((await loadWithFallback(cacheKey, failure, cache, options)).data, ["ICS"]);
});

test("department fallback can retrieve a complete cache even when a write fails", async () => {
  const cacheKey = subjectSnapshotKey("202730", "MAN");
  const cache = store();
  await loadWithFallback(cacheKey, live(["ICS", "VIET"]), cache);
  const result = await loadWithFallback(cacheKey, live(["ICS"], false), { ...cache, write: async () => { throw new Error("write unavailable"); } }, { preferCompleteCache: true });
  assert.equal(result.complete, true);
  assert.ok(result.cachedAt);
  assert.deepEqual(result.data, ["ICS", "VIET"]);
});
