import { readFileSync } from 'node:fs';
import { Client } from 'pg';
import { expect, test as base } from './fixtures/student';

const course = {
  term: 'Fall 2025', subject: 'ICS', courseNumber: '111', title: 'Introduction to Computer Science',
  level: 'Undergraduate', credits: 3, grade: 'A', status: 'completed',
} as const;
const inProgress = { ...course, courseNumber: '211', grade: null, status: 'in_progress' } as const;
const academic = { schemaVersion: '1.0', courses: [course, inProgress] };
const legacy = {
  ...academic,
  student: { firstName: 'Fictional', lastName: 'Student', studentId: '0000-0000' },
  institution: 'Fictional University',
  extra: 'discard me',
  courses: [{ ...course, studentId: '0000-0000' }, inProgress],
};
const originalFileName = 'Fictional-Student-0000-0000.pdf';

const test = base.extend<{ transcriptDatabase: Client }>({
  transcriptDatabase: async ({ baseURL }, provide) => {
    if (!baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname)) {
      throw new Error('Transcript database tests require a local Playwright server.');
    }
    const connectionString = process.env.PLAYWRIGHT_DATABASE_URL;
    if (!connectionString) throw new Error('PLAYWRIGHT_DATABASE_URL is required.');
    const client = new Client({ connectionString, connectionTimeoutMillis: 15_000, query_timeout: 15_000 });
    try {
      await client.connect();
      await provide(client);
    } finally {
      await client.end();
    }
  },
});

test('transcript API stores and returns only academic fields even for legacy uploads', async ({ page, signedIn, transcriptDatabase }) => {
  try {
    const response = await page.request.put('/api/transcript', {
      data: { sourceType: 'pdf', fileName: originalFileName, transcript: legacy },
    });
    expect(response.status()).toBe(200);
    expect((await response.json()).transcript).toMatchObject({ sourceType: 'pdf', fileName: 'transcript.pdf', transcript: academic });
    const saved = await page.request.get('/api/transcript');
    expect(saved.status()).toBe(200);
    expect((await saved.json()).transcript.transcript).toEqual(academic);
    const stored = await transcriptDatabase.query(
      'SELECT t."fileName", t."data" FROM "Transcript" t JOIN "User" u ON u."id" = t."userId" WHERE u."email" = $1',
      [signedIn.email],
    );
    expect(stored.rows).toEqual([{ fileName: 'transcript.pdf', data: academic }]);

    const legacyRow = await transcriptDatabase.query(
      'UPDATE "Transcript" t SET "fileName" = $1, "data" = $2 WHERE t."userId" = (SELECT "id" FROM "User" WHERE "email" = $3)',
      [originalFileName, JSON.stringify(legacy), signedIn.email],
    );
    expect(legacyRow.rowCount).toBe(1);
    const legacyRead = await page.request.get('/api/transcript');
    expect(legacyRead.status()).toBe(200);
    const legacySaved = (await legacyRead.json()).transcript;
    expect(legacySaved.fileName).toBe('transcript.pdf');
    expect(legacySaved.transcript).toEqual(academic);

    const invalid = await page.request.put('/api/transcript', {
      data: { sourceType: 'pdf', transcript: { ...academic, courses: [{ ...course, credits: -1 }] } },
    });
    expect(invalid.status()).toBe(400);
    expect((await (await page.request.get('/api/transcript')).json()).transcript.transcript).toEqual(academic);

    const replacement = await page.request.put('/api/transcript', {
      data: { sourceType: 'csv', transcript: academic },
    });
    expect(replacement.status()).toBe(200);
    expect((await replacement.json()).transcript).toMatchObject({ sourceType: 'csv', fileName: 'transcript.csv', transcript: academic });
    const history = await page.request.get('/api/eligibility/history');
    expect(history.status()).toBe(200);
    expect(await history.json()).toMatchObject({ source: 'account', courses: [
      { subject: 'ICS', courseNumber: '111', grade: 'A', status: 'completed' },
      { subject: 'ICS', courseNumber: '211', grade: null, status: 'in_progress' },
    ] });
  } finally {
    await page.request.delete('/api/transcript');
  }
});

test('privacy migration removes legacy identifiers without changing course order or save dates', async ({ transcriptDatabase }) => {
  await transcriptDatabase.query('BEGIN');
  try {
    await transcriptDatabase.query(`CREATE TEMP TABLE "Transcript" (
      "sourceType" text NOT NULL, "fileName" text NOT NULL, "data" jsonb NOT NULL,
      "updatedAt" timestamptz NOT NULL
    ) ON COMMIT DROP`);
    await transcriptDatabase.query(
      'INSERT INTO pg_temp."Transcript" VALUES ($1, $2, $3, $4), ($5, $6, $7, $4)',
      ['pdf', originalFileName, JSON.stringify(legacy), '2026-12-01T00:00:00Z', 'csv', 'transcript.csv', JSON.stringify(academic)],
    );
    await transcriptDatabase.query('SET LOCAL search_path TO pg_temp, pg_catalog');
    const migration = readFileSync('prisma/migrations/20261205110000_minimize_saved_transcript_data/migration.sql', 'utf8');
    await transcriptDatabase.query(migration);
    const stored = await transcriptDatabase.query('SELECT * FROM pg_temp."Transcript" ORDER BY "sourceType"');
    expect(stored.rows).toEqual([
      { sourceType: 'csv', fileName: 'transcript.csv', data: academic, updatedAt: new Date('2026-12-01T00:00:00Z') },
      { sourceType: 'pdf', fileName: 'transcript.pdf', data: academic, updatedAt: new Date('2026-12-01T00:00:00Z') },
    ]);
    await transcriptDatabase.query(migration);
    expect((await transcriptDatabase.query('SELECT * FROM pg_temp."Transcript" ORDER BY "sourceType"')).rows).toEqual(stored.rows);
  } finally {
    await transcriptDatabase.query('ROLLBACK');
  }
});
