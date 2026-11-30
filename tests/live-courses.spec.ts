import { test, expect } from '@playwright/test';

test('live UH course API returns real course records', async ({ request }) => {
  test.skip(process.env.PLAYWRIGHT_LIVE_UH !== '1', 'Set PLAYWRIGHT_LIVE_UH=1 to check the external UH service.');
  const response = await request.get('/api/courses', { timeout: 45_000 });
  expect(response.ok()).toBeTruthy();
  const courses = await response.json();
  expect(Array.isArray(courses)).toBeTruthy();
  expect(courses.length).toBeGreaterThan(0);
  expect(courses[0]).toMatchObject({ subject: 'ICS', courseNumber: expect.any(String) });
});
