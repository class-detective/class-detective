import { expect, test } from '@playwright/test';

test('course details shows instructor ratings and email on desktop and mobile without duplicate lookups', async ({ page }) => {
  const section = {
    subject: 'ICS', courseNumber: '3140', title: 'Software Engineering I', description: '',
    crn: '12345', section: '001', credits: 3, attributes: [], meetings: [],
    instructors: [{ firstName: 'Test', lastName: 'Instructor', email: 'test@example.com' }],
    seatsAvailable: 10, enrollment: 10, maximumEnrollment: 20, waitlistCount: 0,
  };
  await page.route(/\/api\/courses(?:\?.*)?$/, (route) => route.fulfill({ json: [section, { ...section, crn: '12346', section: '002' }] }));
  const requests: unknown[] = [];
  await page.route('**/api/rmp/ratings', async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ json: { ratings: [{ name: 'Test Instructor', rating: 4.5, numRatings: 10, profileUrl: 'https://www.ratemyprofessors.com/professor/123' }] } });
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/courses/ICS-314?termCode=202730&campusCode=HIL');
  const table = page.getByRole('table');
  await expect(table.getByText('4.5/5')).toHaveCount(2);
  await expect(table.getByRole('link', { name: 'Test Instructor, view on Rate My Professors' }).first()).toHaveAttribute('href', 'https://www.ratemyprofessors.com/professor/123');
  await expect(table.getByRole('link', { name: 'Email Test Instructor' }).first()).toHaveAttribute('href', 'mailto:test@example.com');
  await page.setViewportSize({ width: 320, height: 700 });
  const cards = page.getByRole('list', { name: 'Sections' });
  await expect(cards.getByText('4.5/5')).toHaveCount(2);
  await expect(cards.getByRole('link', { name: 'Email Test Instructor' }).first()).toBeVisible();
  expect(requests).toEqual([{ campusCode: 'HIL', instructors: ['Test Instructor'] }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
