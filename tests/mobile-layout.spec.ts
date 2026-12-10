import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/student';
import { plannedYear, useCourseFixtures } from './fixtures/courses';
import type { SemesterPlan } from '../app/planner/types';

// A small phone (iPhone SE width). Nothing on these pages should make the
// whole page scroll sideways.
test.use({ viewport: { width: 320, height: 700 } });

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'page should not scroll horizontally').toBeLessThanOrEqual(0);
}

test('course browse and details fit a phone and show sections as cards', async ({ page }) => {
  await useCourseFixtures(page);
  await page.goto('/courses');
  await expect(page.getByRole('button', { name: /ICS 314.*Software Engineering I/ })).toBeVisible();
  await expectNoSidewaysScroll(page);

  for (const name of ['Courses', 'About']) {
    const link = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name, exact: true });
    const box = await link.boundingBox();
    expect(box, `${name} link should be on screen`).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(320);
    expect(box!.height, `${name} link should be easy to tap`).toBeGreaterThanOrEqual(32);
  }

  await page.getByRole('button', { name: /ICS 314.*Software Engineering I/ }).click();
  const card = page.getByRole('list', { name: 'Sections' }).getByRole('listitem').filter({ hasText: 'CRN 12345' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Section 001');
  await expect(card).toContainText('MWF 9:00 AM-9:50 AM');
  await expect(page.getByRole('table')).toHaveCount(0);
  await expectNoSidewaysScroll(page);

  await page.getByRole('link', { name: /View course details/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: /ICS 314/ })).toBeVisible();
  const detailsCard = page.getByRole('list', { name: 'Sections' }).getByRole('listitem').filter({ hasText: 'CRN 12345' });
  await expect(detailsCard).toContainText('TEST 100');
  await expect(page.getByRole('table')).toHaveCount(0);
  await expectNoSidewaysScroll(page);
});

test.describe('signed-in phone layouts', () => {
  test.beforeEach(async ({ signedIn }) => {
    test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  });

  test('planner keeps course titles readable and shows one schedule day at a time', async ({ page }) => {
    await useCourseFixtures(page);
    const termCode = `${plannedYear}30`;
    const meeting = (days: string, startTime: string, endTime: string) => ({
      days, startTime, endTime, startDate: `01/15/${plannedYear}`, endDate: `05/15/${plannedYear}`,
      building: 'TEST', room: '100', meetingType: 'LEC',
    });
    const semesters: SemesterPlan[] = [{ term: 'Spring', year: plannedYear, courses: [
      { status: 'scheduled', termCode, crn: '12345', section: '001', code: 'ICS 314', name: 'Software Engineering I', credits: 3, instructors: ['Test Instructor'], meetings: [meeting('MWF', '9:00 AM', '9:50 AM')] },
      { status: 'scheduled', termCode, crn: '12346', section: '001', code: 'ICS 311', name: 'Algorithms', credits: 3, instructors: ['Test Instructor'], meetings: [meeting('TR', '1:30 PM', '2:45 PM')] },
    ] }];
    await page.route('**/api/planner', (route) => route.fulfill({ json: { semesters } }));
    await page.goto('/planner');
    const semester = page.getByRole('region', { name: `Spring ${plannedYear}`, exact: true });
    await expect(semester.getByText('Software Engineering I', { exact: true })).toBeVisible();
    const title = await semester.getByText('Software Engineering I', { exact: true }).boundingBox();
    expect(title!.width, 'course title should not be squeezed into a narrow column').toBeGreaterThan(120);
    await expectNoSidewaysScroll(page);

    const days = page.getByRole('group', { name: 'Day to show' });
    await expect(days).toBeVisible();
    await expect(days.getByRole('button', { name: 'Monday' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: /ICS 314, Monday/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /ICS 311, Tuesday/ })).toBeHidden();

    await days.getByRole('button', { name: 'Tuesday' }).click();
    await expect(page.getByRole('button', { name: /ICS 311, Tuesday/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /ICS 314, Monday/ })).toBeHidden();
    await expectNoSidewaysScroll(page);
  });

  test('wider screens still show the whole week without the day buttons', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await useCourseFixtures(page);
    const termCode = `${plannedYear}30`;
    const semesters: SemesterPlan[] = [{ term: 'Spring', year: plannedYear, courses: [
      { status: 'scheduled', termCode, crn: '12345', section: '001', code: 'ICS 314', name: 'Software Engineering I', credits: 3, instructors: [], meetings: [{
        days: 'MWF', startTime: '9:00 AM', endTime: '9:50 AM', startDate: `01/15/${plannedYear}`, endDate: `05/15/${plannedYear}`,
        building: 'TEST', room: '100', meetingType: 'LEC',
      }] },
    ] }];
    await page.route('**/api/planner', (route) => route.fulfill({ json: { semesters } }));
    await page.goto('/planner');
    await expect(page.getByRole('button', { name: /ICS 314, Monday/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /ICS 314, Friday/ })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Day to show' })).toBeHidden();
  });
});
