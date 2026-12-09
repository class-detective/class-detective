import { test, expect } from './fixtures/student';
import { deleteTestAccounts, withTestDatabase } from './fixtures/database';
import { LoginPage } from './pages/AuthPages';

const protectedApis = ['/api/auth/session', '/api/friends', '/api/transcript', '/api/planner', '/api/eligibility/history'];

test('concurrent requests using an expired session are rejected without server errors', async ({ page, signedIn, baseURL }) => {
  await withTestDatabase(baseURL, async (client) => {
    const result = await client.query(
      'UPDATE "Session" SET "expiresAt" = NOW() - INTERVAL \'1 minute\' WHERE "userId" = (SELECT "id" FROM "User" WHERE "email" = $1)',
      [signedIn.email],
    );
    expect(result.rowCount).toBeGreaterThan(0);
  });

  const responses = await Promise.all(protectedApis.map(path => page.request.get(path)));
  for (const response of responses) {
    expect(response.status(), response.url()).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'Not signed in.' });
  }

  await withTestDatabase(baseURL, async (client) => {
    const result = await client.query('SELECT "id" FROM "Session" WHERE "userId" = (SELECT "id" FROM "User" WHERE "email" = $1)', [signedIn.email]);
    expect(result.rowCount).toBe(0);
  });
  await page.goto('/dashboard');
  await new LoginPage(page).verifyAvailable();
});

test('a session cookie from a deleted account cannot access protected routes', async ({ page, signedIn, baseURL }) => {
  await withTestDatabase(baseURL, client => deleteTestAccounts(client, [signedIn.email]));

  const responses = await Promise.all(protectedApis.map(path => page.request.get(path)));
  for (const response of responses) {
    expect(response.status(), response.url()).toBe(401);
  }

  for (const path of ['/dashboard', '/planner', '/academic-history', '/friends', '/upload']) {
    await page.goto(path);
    await new LoginPage(page).verifyAvailable();
  }
});
