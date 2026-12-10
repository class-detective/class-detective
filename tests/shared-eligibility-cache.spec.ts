import { expect, test } from './fixtures/student';
import { withTestDatabase } from './fixtures/database';

const termCode = '209930';
const key = `sections:v1:${termCode}:MAN:ICS`;
const fetchedAt = '2026-12-09T18:00:00.000Z';
const courses = [{ subject: 'ICS', courseNumber: '3140', title: 'Cached Software Engineering', description: 'Pre: ICS 211.', crn: '54558', section: '001', credits: 3, attributes: [], instructors: [], meetings: [], seatsAvailable: 5, enrollment: 15, maximumEnrollment: 20, waitlistAvailable: 2, waitlistCount: 0 }];
const transcript = { sourceType: 'csv', transcript: { schemaVersion: '1.0', courses: [{ term: 'Fall 2025', subject: 'ICS', courseNumber: '211', title: 'Programming II', level: 'Undergraduate', credits: 3, grade: 'A', status: 'completed' }] } };

test('shared eligibility uses cached prerequisites and current private transcripts during a simulated UH outage', async ({ page, playwright, baseURL, student, createStudent }) => {
  const friendSession = await playwright.request.newContext({ baseURL });
  try {
    await withTestDatabase(baseURL, async (client) => {
      await client.query('INSERT INTO "CourseDataSnapshot" ("key", "data", "fetchedAt", "complete") VALUES ($1, $2::jsonb, $3, true) ON CONFLICT ("key") DO UPDATE SET "data"=EXCLUDED."data", "fetchedAt"=EXCLUDED."fetchedAt", "complete"=EXCLUDED."complete"', [key, JSON.stringify(courses), fetchedAt]);
    });
    const first = await page.request.post('/api/auth/register', { data: student });
    const second = await friendSession.post('/api/auth/register', { data: createStudent('Cached Eligibility Friend') });
    expect(first.status()).toBe(201);
    expect(second.status()).toBe(201);
    const { account: me } = await first.json();
    const { account: friend } = await second.json();
    const myUrl = `/api/friends/${friend.id}/eligibility`;
    const friendUrl = `/api/friends/${me.id}/eligibility`;
    const search = `${myUrl}?termCode=${termCode}&subjectCode=ICS`;
    expect((await page.request.post('/api/friends', { data: { action: 'send', userId: friend.id } })).status()).toBe(200);
    expect((await friendSession.post('/api/friends', { data: { action: 'accept', userId: me.id } })).status()).toBe(200);
    expect((await page.request.put('/api/transcript', { data: transcript })).status()).toBe(200);
    expect((await friendSession.put('/api/transcript', { data: transcript })).status()).toBe(200);
    expect((await page.request.post(myUrl, { data: { share: true } })).status()).toBe(200);
    expect((await friendSession.post(friendUrl, { data: { share: true } })).status()).toBe(200);
    const result = await page.request.get(search);
    expect(result.status()).toBe(200);
    expect(await result.json()).toEqual({ status: 'ready', sharing: true, friendSharing: true, cachedAt: fetchedAt, courses: [{ subject: 'ICS', courseNumber: '314', title: 'Cached Software Engineering', status: 'eligible' }] });
    expect((await friendSession.post(friendUrl, { data: { share: false } })).status()).toBe(200);
    expect(await (await page.request.get(search)).json()).toMatchObject({ status: 'not_sharing', friendSharing: false });
  } finally {
    await friendSession.dispose();
    await withTestDatabase(baseURL, (client) => client.query('DELETE FROM "CourseDataSnapshot" WHERE "key" = $1', [key]));
  }
});
