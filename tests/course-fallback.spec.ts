import { test, expect } from '@playwright/test';

const section = {
  subject: 'ICS', courseNumber: '3140', title: 'Software Engineering',
  description: 'Pre: ICS 211.', crn: '54558', section: '001', credits: 3,
  attributes: [], instructors: [], meetings: [],
  seatsAvailable: null, enrollment: null, maximumEnrollment: null,
  waitlistAvailable: null, waitlistCount: null,
};

test('course browser and details remain usable when enrollment counts are unknown', async ({ page }) => {
  await page.route(/\/api\/courses(?:\?.*)?$/, (route) => route.fulfill({ json: [section] }));
  await page.route(/\/api\/subjects(?:\?.*)?$/, (route) => route.fulfill({ json: ['ICS'] }));
  await page.goto('/courses');
  await expect(page.getByText('Live seat availability is unavailable', { exact: false })).toBeVisible();
  await expect(page.getByText('Seats unknown', { exact: true })).toBeVisible();
  await expect(page.getByText('Full', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /ICS 314.*Software Engineering/ }).click();
  await expect(page.getByRole('cell', { name: 'Unknown', exact: true })).toBeVisible();
  await page.goto('/courses/ICS-314');
  await expect(page.getByRole('heading', { name: /ICS 314/ })).toBeVisible();
  await expect(page.getByText('Live seat availability is unavailable', { exact: false })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Unknown', exact: true })).toHaveCount(2);
  await expect(page.getByText('Full', { exact: true })).toHaveCount(0);
});
