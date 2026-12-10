import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { withTestDatabase } from './fixtures/database';

const termCode = '209930';
const campusCode = 'MAN';
const courseKey = `sections:v1:${termCode}:${campusCode}:ICS`;
const subjectKey = `subjects:v1:${termCode}:${campusCode}`;
const fetchedAt = '2026-12-09T18:00:00.000Z';
const section = {
  subject: 'ICS', courseNumber: '3140', title: 'Cached Software Engineering', description: 'Pre: ICS 211.',
  crn: '54558', section: '001', credits: 3, attributes: [], instructors: [], meetings: [],
  seatsAvailable: 5, enrollment: 15, maximumEnrollment: 20, waitlistAvailable: 2, waitlistCount: 0,
};

test('course and subject APIs use PostgreSQL snapshots during a simulated total UH outage', async ({ request, baseURL }) => {
  await withTestDatabase(baseURL, async (client) => {
    for (const [key, data] of [[courseKey, [section]], [subjectKey, ['ICS']]] as const) {
      await client.query('INSERT INTO "CourseDataSnapshot" ("key", "data", "fetchedAt", "complete") VALUES ($1, $2::jsonb, $3, true) ON CONFLICT ("key") DO UPDATE SET "data"=EXCLUDED."data", "fetchedAt"=EXCLUDED."fetchedAt", "complete"=EXCLUDED."complete"', [key, JSON.stringify(data), fetchedAt]);
    }
    try {
      const courses = await request.get(`/api/courses?termCode=${termCode}&campusCode=${campusCode}&subjectCode=ICS`);
      expect(courses.ok()).toBeTruthy();
      expect(courses.headers()['x-course-data-source']).toBe('cached');
      expect(courses.headers()['x-course-cached-at']).toBe(fetchedAt);
      expect(await courses.json()).toEqual([{ ...section, seatsAvailable: null, enrollment: null, maximumEnrollment: null, waitlistAvailable: null, waitlistCount: null }]);
      const subjects = await request.get(`/api/subjects?termCode=${termCode}&campusCode=${campusCode}`);
      expect(subjects.ok()).toBeTruthy();
      expect(subjects.headers()['x-course-data-source']).toBe('cached');
      expect(await subjects.json()).toEqual(['ICS']);
      const miss = await request.get(`/api/courses?termCode=${termCode}&campusCode=${campusCode}&subjectCode=MATH`);
      expect(miss.status()).toBe(500);
      const saved = await client.query('SELECT "data", "fetchedAt" FROM "CourseDataSnapshot" WHERE "key" = $1', [courseKey]);
      expect(saved.rows[0].data).toEqual([section]);
      expect(saved.rows[0].fetchedAt.toISOString()).toBe(fetchedAt);
    } finally {
      await client.query('DELETE FROM "CourseDataSnapshot" WHERE "key" = ANY($1::varchar[])', [[courseKey, subjectKey]]);
    }
  });
});

test('cached course results display the original timestamp on browse and details', async ({ page }) => {
  const headers = { 'X-Course-Data-Source': 'cached', 'X-Course-Cached-At': fetchedAt };
  const cachedSection = { ...section, seatsAvailable: null, enrollment: null, maximumEnrollment: null, waitlistAvailable: null, waitlistCount: null };
  await page.route(/\/api\/courses(?:\?.*)?$/, (route) => route.fulfill({ json: [cachedSection], headers }));
  await page.route(/\/api\/subjects(?:\?.*)?$/, (route) => route.fulfill({ json: ['ICS'], headers }));
  await page.goto('/courses');
  await expect(page.getByText('Showing cached course information.', { exact: false })).toBeVisible();
  await expect(page.getByText('Showing a saved department list.', { exact: false })).toBeVisible();
  await expect(page.getByText('Seats unknown', { exact: true })).toBeVisible();
  await expect(page.locator(`time[datetime="${fetchedAt}"]`)).toHaveCount(2);
  await page.goto('/courses/ICS-314');
  await expect(page.getByRole('heading', { name: /ICS 314/ })).toBeVisible();
  await expect(page.getByText('Showing cached course information.', { exact: false })).toBeVisible();
  await expect(page.locator(`time[datetime="${fetchedAt}"]`)).toHaveCount(1);
});

test('PostgreSQL cache writes retain complete and newer snapshots', async ({ baseURL }) => {
  const run = promisify(execFile);
  await run(process.execPath, ['--import', 'tsx', resolve('tests/fixtures/course-cache-write-check.ts'), baseURL ?? ''], {
    timeout: 45_000,
  });
});
