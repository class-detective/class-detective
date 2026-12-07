import { Client } from 'pg';

function databaseIdentity(connectionString: string) {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('Invalid PostgreSQL connection URL in database configuration.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('Database configuration must use PostgreSQL connection URLs.');
  }
  const host = url.hostname.toLowerCase();
  const database = decodeURIComponent(url.pathname.slice(1));
  const port = url.port || '5432';
  if (host === 'db.prisma.io' || host === 'pooled.db.prisma.io') {
    return `prisma:${decodeURIComponent(url.username)}:${database}`;
  }
  return `${host}:${port}/${database}`;
}

export function getTestDatabaseUrls(env: NodeJS.ProcessEnv = process.env) {
  const direct = env.PLAYWRIGHT_DATABASE_URL;
  const pooled = env.PLAYWRIGHT_DATABASE_URL_POOLED;
  if (!direct || !pooled) {
    throw new Error('Set PLAYWRIGHT_DATABASE_URL and PLAYWRIGHT_DATABASE_URL_POOLED in .env.local to run end-to-end tests.');
  }

  const testIdentities = [databaseIdentity(direct), databaseIdentity(pooled)];
  const applicationUrls = [env.DATABASE_URL, env.DATABASE_URL_POOLED].filter((url): url is string => Boolean(url));
  if (applicationUrls.some((url) => testIdentities.includes(databaseIdentity(url)))) {
    throw new Error('Playwright database configuration overlaps with the application database. Use a separate test database.');
  }
  return { direct, pooled };
}

export async function withTestDatabase<T>(baseURL: string | undefined, action: (client: Client) => Promise<T>): Promise<T> {
  if (!baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname)) {
    throw new Error('PostgreSQL tests require a local Playwright server.');
  }
  const { pooled } = getTestDatabaseUrls();
  const client = new Client({
    connectionString: pooled,
    connectionTimeoutMillis: 15_000,
    query_timeout: 15_000,
  });
  try {
    await client.connect();
    return await action(client);
  } finally {
    await client.end();
  }
}

export async function deleteTestAccounts(client: Client, emails: readonly string[]) {
  if (emails.some((email) => !/^playwright-(chromium|firefox|webkit)-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}@example\.test$/.test(email))) {
    throw new Error('Refusing to delete an account without a generated Playwright email.');
  }
  if (!emails.length) return;
  await client.query('DELETE FROM "User" WHERE "email" = ANY($1::varchar[])', [[...emails]]);
}
