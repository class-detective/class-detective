import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/student';
import { plannedYear } from './fixtures/courses';
import { PlannerPage } from './pages/PlannerPage';
import type { ScheduledCourse, SemesterPlan } from '../app/planner/types';

const termCode = `${plannedYear}30`;
const meeting = { days: 'MWF', startTime: '9:00 AM', endTime: '9:50 AM', startDate: '', endDate: '', building: 'TEST', room: '100', meetingType: 'LEC' };
const saved: ScheduledCourse = { status: 'scheduled', termCode, code: 'ICS 314', name: 'Software Engineering', description: 'Pre: ICS 211.', crn: '12345', section: '001', credits: 3, colorIndex: 4, instructors: ['Test Instructor'], meetings: [meeting] };
const section = { subject: 'ICS', courseNumber: '3140', title: saved.name, description: saved.description, crn: saved.crn, section: saved.section, credits: saved.credits, instructors: [{ firstName: 'Test', lastName: 'Instructor' }], meetings: [meeting], attributes: [] };
const liveHeaders = { 'X-Course-Data-Source': 'live', 'X-Course-Data-Completeness': 'complete' };

async function setup(page: Page, courses: ScheduledCourse[] = [saved]) {
  let plan: SemesterPlan[] = [{ term: 'Spring', year: plannedYear, courses }];
  const saves: SemesterPlan[][] = [];
  await page.route('**/api/planner', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { semesters: plan } });
    plan = route.request().postDataJSON().semesters;
    saves.push(plan);
    return route.fulfill({ json: { saved: true } });
  });
  await page.route(/\/api\/subjects(?:\?.*)?$/, (route) => route.fulfill({ json: ['ICS', 'MATH'] }));
  await page.route('**/api/planner/terms', (route) => route.fulfill({ json: { terms: [termCode], complete: true } }));
  return { saves, card: page.getByRole('region', { name: `Spring ${plannedYear}`, exact: true }) };
}

test.describe('saved Planner section validation', () => {
  test.beforeEach(({ signedIn }) => {
    test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  });

  test('removed section can be replaced without removing the planned course or color', async ({ page }) => {
    const { saves, card } = await setup(page);
    const replacement = { ...section, crn: '12346', section: '002', meetings: [{ ...meeting, startTime: '11:00 AM', endTime: '11:50 AM' }] };
    await page.route(/\/api\/courses(?:\?.*)?$/, (route) => route.fulfill({ headers: liveHeaders, json: [replacement] }));
    await new PlannerPage(page).goto();
    await expect(card.getByText('Saved section no longer listed', { exact: true })).toBeVisible();
    expect(saves).toHaveLength(0);
    await card.getByRole('button', { name: 'Show planned information for ICS 314', exact: true }).click();
    await expect(card.getByText('CRN 12345 · Section 001', { exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Change section', exact: true }).click();
    await card.getByRole('button', { name: 'Replace ICS 314, CRN 12346', exact: true }).click();
    await expect.poll(() => saves.at(-1)?.[0].courses).toMatchObject([{ code: 'ICS 314', crn: '12346', colorIndex: 4 }]);
    await expect(card.getByText('CRN 12346 · Section 002', { exact: true })).toBeVisible();
    await expect(card.getByText('Saved section no longer listed', { exact: true })).toHaveCount(0);
    await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
    await page.reload();
    await expect(card.getByText('Saved sections checked.', { exact: false })).toBeVisible();
    await expect(card.getByText('Saved section no longer listed', { exact: true })).toHaveCount(0);
    await card.getByRole('button', { name: 'Show planned information for ICS 314', exact: true }).click();
    await expect(card.getByText('CRN 12346 · Section 002', { exact: true })).toBeVisible();
  });

  test('changed section requires explicit update and still checks time conflicts', async ({ page }) => {
    const other: ScheduledCourse = { ...saved, code: 'ICS 311', crn: '22222', name: 'Algorithms', colorIndex: 2, meetings: [{ ...meeting, startTime: '11:00 AM', endTime: '11:50 AM' }] };
    const { saves, card } = await setup(page, [saved, other]);
    const current = { ...section, credits: 4, meetings: [{ ...meeting, room: '200' }] };
    const conflict = { ...section, crn: '12346', section: '002', meetings: other.meetings };
    await page.route(/\/api\/courses(?:\?.*)?$/, (route) => route.fulfill({ headers: liveHeaders, json: [current, conflict, { ...section, courseNumber: '3110', crn: other.crn, title: other.name, meetings: other.meetings }] }));
    await new PlannerPage(page).goto();
    await expect(card.getByText('Saved section information changed', { exact: true })).toBeVisible();
    await expect(card.getByText('Changed: credits, meeting times or locations.', { exact: true })).toBeVisible();
    expect(saves).toHaveLength(0);
    await card.getByRole('button', { name: 'Show planned information for ICS 314', exact: true }).click();
    await card.getByRole('button', { name: 'Review / change section', exact: true }).click();
    await expect(card.getByRole('button', { name: 'Replace ICS 314, CRN 12346', exact: true })).toBeDisabled();
    await expect(card.getByText('Time conflict with ICS 311.', { exact: true })).toBeVisible();
    await card.getByRole('button', { name: 'Update ICS 314, CRN 12345', exact: true }).click();
    await expect.poll(() => saves.at(-1)?.[0].courses).toMatchObject([{ code: 'ICS 314', crn: '12345', credits: 4, colorIndex: 4, meetings: current.meetings }, { code: 'ICS 311', crn: '22222' }]);
    await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
  });

  test('failed, cached and partial responses keep original sections until a complete live recheck', async ({ page }) => {
    const { saves, card } = await setup(page);
    let mode: 'failed' | 'cached' | 'partial' | 'live' = 'failed';
    const alternative = { ...section, crn: '12346', section: '002' };
    await page.route(/\/api\/courses(?:\?.*)?$/, (route) => {
      if (mode === 'failed') return route.fulfill({ status: 503, json: { error: 'Unavailable' } });
      const headers = mode === 'cached' ? { ...liveHeaders, 'X-Course-Data-Source': 'cached', 'X-Course-Cached-At': '2026-12-09T00:00:00Z' } : mode === 'partial' ? { ...liveHeaders, 'X-Course-Data-Completeness': 'partial' } : liveHeaders;
      return route.fulfill({ headers, json: [alternative] });
    });
    await new PlannerPage(page).goto();
    const unverified = card.getByText('Saved section could not be verified', { exact: true });
    await expect(unverified).toBeVisible();
    const recheck = card.getByRole('button', { name: 'Recheck saved sections' });
    for (const next of ['cached', 'partial'] as const) {
      mode = next;
      const response = page.waitForResponse(/\/api\/courses(?:\?.*)?$/);
      await recheck.click();
      await response;
      await expect(unverified).toBeVisible();
      await expect(card.getByText('Saved section no longer listed', { exact: true })).toHaveCount(0);
    }
    await card.getByRole('button', { name: 'Show planned information for ICS 314', exact: true }).click();
    await card.getByRole('button', { name: 'Change section', exact: true }).click();
    await expect(card.getByText('Live, complete course data is required to replace a saved section.', { exact: false })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Add ICS 314, CRN 12346', exact: true })).toBeDisabled();
    expect(saves).toHaveLength(0);
    mode = 'live';
    await recheck.click();
    await expect(card.getByText('Saved section no longer listed', { exact: true })).toBeVisible();
    expect(saves).toHaveLength(0);
  });
});
