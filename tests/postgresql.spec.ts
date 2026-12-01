import { createHash } from 'node:crypto';
import { Client } from 'pg';
import { test as base, expect } from './fixtures/student';

const test = base.extend<{ database: Client }>({
  database: async ({ baseURL }, provide) => {
    if (!baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname)) {
      throw new Error('PostgreSQL tests require a local Playwright server.');
    }

    const connectionString = process.env.PLAYWRIGHT_DATABASE_URL_POOLED;
    if (!connectionString) {
      throw new Error('PLAYWRIGHT_DATABASE_URL_POOLED is required for PostgreSQL tests.');
    }

    const client = new Client({
      connectionString,
      connectionTimeoutMillis: 15_000,
      query_timeout: 15_000,
    });

    try {
      await client.connect();
      await provide(client);
    } finally {
      await client.end();
    }
  },
});

test('PostgreSQL preserves account details across independent login sessions', async ({ request, playwright, baseURL, student, database }) => {
  const freshSession = await playwright.request.newContext({ baseURL });

  try {
    const registration = await request.post('/api/auth/register', { data: student });
    expect(registration.status()).toBe(201);
    const { account } = await registration.json();
    const profile = {
      id: account.id,
      email: student.email,
      fullName: student.fullName,
      major: student.major,
    };
    expect(account).toMatchObject(profile);

    const stored = await database.query(
      'SELECT "id", "email", "fullName", "major" FROM "User" WHERE "email" = $1',
      [student.email],
    );
    expect(stored.rows).toEqual([profile]);

    const logout = await request.delete('/api/auth/session');
    expect(logout.status()).toBe(204);
    const signedOut = await freshSession.get('/api/auth/session');
    expect(signedOut.status()).toBe(401);

    const login = await freshSession.post('/api/auth/login', {
      data: { email: student.email, password: student.password },
    });
    expect(login.status()).toBe(200);
    const session = await freshSession.get('/api/auth/session');
    expect(session.status()).toBe(200);
    expect(await session.json()).toMatchObject({ user: profile });
  } finally {
    try {
      await request.delete('/api/auth/session');
      await freshSession.delete('/api/auth/session');
    } finally {
      await freshSession.dispose();
    }
  }
});

test('PostgreSQL rejects duplicate accounts and preserves the original profile', async ({ request, student, database }) => {
  try {
    const registration = await request.post('/api/auth/register', { data: student });
    expect(registration.status()).toBe(201);
    const { account } = await registration.json();

    const duplicate = await request.post('/api/auth/register', {
      data: { ...student, email: student.email.toUpperCase(), fullName: 'Duplicate Test Student' },
    });
    expect(duplicate.status()).toBe(409);

    const stored = await database.query(
      'SELECT "id", "email", "fullName", "major" FROM "User" WHERE LOWER("email") = $1',
      [student.email],
    );
    expect(stored.rows).toEqual([{
      id: account.id,
      email: student.email,
      fullName: student.fullName,
      major: student.major,
    }]);

    const logout = await request.delete('/api/auth/session');
    expect(logout.status()).toBe(204);
    const invalidLogin = await request.post('/api/auth/login', {
      data: { email: student.email, password: `${student.password}-incorrect` },
    });
    expect(invalidLogin.status()).toBe(401);
    const session = await request.get('/api/auth/session');
    expect(session.status()).toBe(401);
  } finally {
    await request.delete('/api/auth/session');
  }
});

test('PostgreSQL stores hashed session tokens and revokes them on logout', async ({ request, playwright, baseURL, student, database }) => {
  try {
    const registration = await request.post('/api/auth/register', { data: student });
    expect(registration.status()).toBe(201);
    const { account } = await registration.json();
    const state = await request.storageState();
    const cookie = state.cookies.find(({ name }) => name === 'class_detective_session');
    if (!cookie) {
      throw new Error('Registration did not issue a session cookie.');
    }

    const tokenHash = createHash('sha256').update(cookie.value).digest('hex');
    const stored = await database.query(
      'SELECT "userId", "expiresAt" > NOW() AS "active" FROM "Session" WHERE "tokenHash" = $1',
      [tokenHash],
    );
    expect(stored.rows).toEqual([{ userId: account.id, active: true }]);

    const replay = await playwright.request.newContext({ baseURL, storageState: state });
    try {
      const active = await replay.get('/api/auth/session');
      expect(active.status()).toBe(200);
      const logout = await request.delete('/api/auth/session');
      expect(logout.status()).toBe(204);

      const revoked = await database.query(
        'SELECT 1 FROM "Session" WHERE "tokenHash" = $1',
        [tokenHash],
      );
      expect(revoked.rowCount).toBe(0);
      const rejected = await replay.get('/api/auth/session');
      expect(rejected.status()).toBe(401);
    } finally {
      await replay.dispose();
    }
  } finally {
    await request.delete('/api/auth/session');
  }
});
