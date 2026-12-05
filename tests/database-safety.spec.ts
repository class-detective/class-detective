import { test, expect } from '@playwright/test';
import type { Client } from 'pg';
import { deleteTestAccounts, getTestDatabaseUrls } from './fixtures/database';

const env = {
  NODE_ENV: 'test' as const,
  PLAYWRIGHT_DATABASE_URL: 'postgres://testing:password@db.prisma.io:5432/postgres',
  PLAYWRIGHT_DATABASE_URL_POOLED: 'postgres://testing:password@pooled.db.prisma.io:5432/postgres',
  DATABASE_URL: 'postgres://application:password@db.prisma.io:5432/postgres',
  DATABASE_URL_POOLED: 'postgres://application:password@pooled.db.prisma.io:5432/postgres',
};

test('Playwright database configuration rejects application database overlap', () => {
  expect(getTestDatabaseUrls(env)).toEqual({ direct: env.PLAYWRIGHT_DATABASE_URL, pooled: env.PLAYWRIGHT_DATABASE_URL_POOLED });
  expect(() => getTestDatabaseUrls({ ...env, PLAYWRIGHT_DATABASE_URL: env.DATABASE_URL })).toThrow(/overlaps/);
  expect(() => getTestDatabaseUrls({ ...env, PLAYWRIGHT_DATABASE_URL_POOLED: env.DATABASE_URL_POOLED })).toThrow(/overlaps/);
  expect(() => getTestDatabaseUrls({ ...env, PLAYWRIGHT_DATABASE_URL: 'postgres://application:other@pooled.db.prisma.io/postgres?sslmode=require' })).toThrow(/overlaps/);
  expect(() => getTestDatabaseUrls({ ...env, PLAYWRIGHT_DATABASE_URL: '' })).toThrow(/Set PLAYWRIGHT_DATABASE_URL/);
});

test('Playwright cleanup refuses non-test emails and deletes only explicitly listed accounts', async () => {
  const emails = ['playwright-chromium-12345678-1234-4123-8123-123456789abc@example.test', 'playwright-chromium-12345678-1234-4123-8123-123456789abd@example.test'];
  const calls: unknown[][] = [];
  const client = { query: async (...args: unknown[]) => { calls.push(args); } } as unknown as Client;
  await expect(deleteTestAccounts(client, [emails[0], 'student@example.com'])).rejects.toThrow(/Refusing/);
  await deleteTestAccounts(client, []);
  expect(calls).toEqual([]);
  await deleteTestAccounts(client, emails);
  expect(calls).toEqual([['DELETE FROM "User" WHERE "email" = ANY($1::varchar[])', [emails]]]);
});
