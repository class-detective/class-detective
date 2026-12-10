import { expect, test } from './fixtures/student';
import { plannedYear } from './fixtures/courses';
import { PlannerPage } from './pages/PlannerPage';

test('planner identifies cached search results and allows planning with the available information', async ({ page, signedIn }) => {
  test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  const fetchedAt = '2026-12-09T18:00:00.000Z';
  await page.route(/\/api\/subjects(?:\?.*)?$/, (route) => route.fulfill({ json: ['ICS', 'MATH'] }));
  await page.route('**/api/planner/terms', (route) => route.fulfill({ json: { terms: [`${plannedYear}30`], complete: true } }));
  await page.route(/\/api\/courses(?:\?.*)?$/, (route) => route.fulfill({
    headers: { 'X-Course-Data-Source': 'cached', 'X-Course-Cached-At': fetchedAt },
    json: [{ subject: 'ICS', courseNumber: '3140', title: 'Cached Software Engineering', description: 'Pre: ICS 211.', crn: '54558', section: '001', credits: 3, attributes: [], instructors: [], meetings: [], seatsAvailable: null, enrollment: null, maximumEnrollment: null, waitlistAvailable: null, waitlistCount: null }],
  }));
  const planner = new PlannerPage(page);
  await planner.goto();
  await planner.addSemester();
  const semester = page.getByRole('region', { name: `Spring ${plannedYear}`, exact: true });
  await semester.getByPlaceholder('Search courses...').fill('ICS 314');
  await expect(semester.getByText('Showing cached course information.', { exact: false })).toBeVisible();
  await expect(semester.locator(`time[datetime="${fetchedAt}"]`)).toBeVisible();
  await semester.getByRole('button', { name: 'Add ICS 314, CRN 54558', exact: true }).click();
  await expect(semester.getByRole('button', { name: 'Show planned information for ICS 314', exact: true })).toBeVisible();
  await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
});
