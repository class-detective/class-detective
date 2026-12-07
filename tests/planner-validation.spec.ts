import { expect, test } from './fixtures/student';
import { plannedYear, useCourseFixtures } from './fixtures/courses';
import { PlannerPage } from './pages/PlannerPage';
import type { Page } from '@playwright/test';
import type { PlannedCourse, SemesterPlan, Term } from '../app/planner/types';
import { getPlanValidationError, isSemesterPlanList, MAX_COURSES_PER_SEMESTER, MAX_PLAN_BODY_LENGTH, MAX_SEMESTERS } from '../app/planner/planValidation';

const termCode = `${plannedYear}30`;

function provisionalCourse(code: string): PlannedCourse {
  return {
    status: 'provisional',
    termCode,
    referenceTermCode: termCode,
    crn: null,
    section: null,
    code,
    name: 'Fictional course',
    credits: 3,
    instructors: [],
    meetings: [],
  };
}

function semester(courses: PlannedCourse[] = []): SemesterPlan {
  return { term: 'Spring', year: plannedYear, courses };
}

async function usePlanFixture(page: Page, initial: SemesterPlan[]) {
  let savedPlan = initial;
  const saves: SemesterPlan[][] = [];
  await page.route('**/api/planner', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: { semesters: savedPlan } });
      return;
    }
    const body = route.request().postData() ?? '';
    const { semesters } = JSON.parse(body);
    expect(isSemesterPlanList(semesters)).toBeTruthy();
    expect(body.length).toBeLessThanOrEqual(MAX_PLAN_BODY_LENGTH);
    savedPlan = semesters;
    saves.push(savedPlan);
    await route.fulfill({ json: { saved: true } });
  });
  return saves;
}

test('plan validation matches backend limits and serialized request size', () => {
  const empty = semester();
  const full = Array.from({ length: MAX_COURSES_PER_SEMESTER }, (_, index) => provisionalCourse(`ICS ${index + 100}`));
  expect(getPlanValidationError(Array.from({ length: MAX_SEMESTERS }, () => empty))).toBe('');
  expect(getPlanValidationError(Array.from({ length: MAX_SEMESTERS + 1 }, () => empty))).toContain('semesters');
  expect(getPlanValidationError([semester(full)])).toBe('');
  expect(getPlanValidationError([semester([...full, provisionalCourse('ICS 999')])])).toContain('courses');
  expect(getPlanValidationError([semester([{ ...full[0], credits: 31 }])])).not.toBe('');
  expect(getPlanValidationError([semester([{ ...full[0], name: 'X'.repeat(501) }])])).not.toBe('');
  expect(getPlanValidationError([semester([{ ...full[0], description: 'X'.repeat(5001) }])])).not.toBe('');

  const largePlan = Array.from({ length: 5 }, (_, index) => ({
    ...semester(full.map((course) => ({ ...course, description: 'X'.repeat(4500) }))),
    year: plannedYear + index,
  }));
  const room = MAX_PLAN_BODY_LENGTH - JSON.stringify({ semesters: largePlan }).length;
  expect(room).toBeGreaterThan(0);
  let remaining = room;
  for (const entry of largePlan) {
    for (const course of entry.courses) {
      const amount = Math.min(499, remaining);
      course.description += 'X'.repeat(amount);
      remaining -= amount;
    }
  }
  expect(remaining).toBe(0);
  expect(JSON.stringify({ semesters: largePlan }).length).toBe(MAX_PLAN_BODY_LENGTH);
  expect(isSemesterPlanList(largePlan)).toBeTruthy();
  expect(getPlanValidationError(largePlan)).toBe('');
  largePlan[0].courses[0].description += 'X';
  expect(isSemesterPlanList(largePlan)).toBeTruthy();
  expect(getPlanValidationError(largePlan)).toContain('too large');
});

test.describe('planner validation', () => {
  test.beforeEach(async ({ signedIn }) => {
    test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  });

  test('planner prevents adding a semester beyond the limit and allows adding after removal', async ({ page }) => {
    await useCourseFixtures(page);
    const terms: Term[] = ['Spring', 'Summer', 'Fall'];
    const initial = Array.from({ length: MAX_SEMESTERS }, (_, index) => ({
      year: 2000 + Math.floor(index / terms.length),
      term: terms[index % terms.length],
      courses: [],
    }));
    const saves = await usePlanFixture(page, initial);
    const planner = new PlannerPage(page);
    await planner.goto();

    const addButton = page.getByRole('button', { name: '+ Add Semester', exact: true });
    await expect(addButton).toBeDisabled();
    await expect(page.getByText(`A course plan can contain up to ${MAX_SEMESTERS} semesters.`, { exact: false })).toBeVisible();
    expect(saves).toHaveLength(0);

    const first = page.getByRole('region', { name: 'Spring 2000', exact: true });
    await first.getByRole('button', { name: 'Remove semester', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove Semester', exact: true }).click();
    await expect(addButton).toBeEnabled();
    await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
    await expect.poll(() => saves.at(-1)?.length).toBe(MAX_SEMESTERS - 1);

    await planner.addSemester();
    await expect(addButton).toBeDisabled();
    await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
    await expect.poll(() => saves.at(-1)?.length).toBe(MAX_SEMESTERS);
  });

  test('planner enforces the course limit without blocking provisional section selection', async ({ page }) => {
    await useCourseFixtures(page);
    const initial = [semester([
      provisionalCourse('ICS 314'),
      ...Array.from({ length: MAX_COURSES_PER_SEMESTER - 1 }, (_, index) => provisionalCourse(`ICS ${index + 100}`)),
    ])];
    const saves = await usePlanFixture(page, initial);
    const planner = new PlannerPage(page);
    await planner.goto();

    const card = page.getByRole('region', { name: `Spring ${plannedYear}`, exact: true });
    await expect(card.getByText(`A semester can contain up to ${MAX_COURSES_PER_SEMESTER} courses.`, { exact: false })).toBeVisible();
    await card.getByPlaceholder('Search courses...').fill('ICS 311');
    await expect(card.getByRole('button', { name: 'Add ICS 311, CRN 12346', exact: true })).toBeDisabled();
    expect(saves).toHaveLength(0);

    await card.getByPlaceholder('Search courses...').fill('ICS 314');
    const selectSection = card.getByRole('button', { name: 'Add ICS 314, CRN 12345', exact: true });
    await expect(selectSection).toBeEnabled();
    await selectSection.click();
    await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
    await expect.poll(() => saves.at(-1)?.[0].courses.find((course) => course.code === 'ICS 314')?.status).toBe('scheduled');
    expect(saves.at(-1)?.[0].courses).toHaveLength(MAX_COURSES_PER_SEMESTER);

    await card.getByRole('button', { name: 'Show planned information for ICS 100', exact: true }).click();
    await card.getByRole('button', { name: `Remove ICS 100 from Spring ${plannedYear}`, exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove Course', exact: true }).click();
    await expect(card.getByText(`A semester can contain up to ${MAX_COURSES_PER_SEMESTER} courses.`, { exact: false })).toHaveCount(0);
    await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
    await expect.poll(() => saves.at(-1)?.[0].courses.length).toBe(MAX_COURSES_PER_SEMESTER - 1);
  });

  test('planner rejects invalid course data before autosaving and allows a valid course', async ({ page }) => {
    await useCourseFixtures(page);
    await page.route(/\/api\/courses(?:\?.*)?$/, async (route) => {
      await route.fulfill({ json: [
        { subject: 'ICS', courseNumber: '3140', title: 'Invalid credits', crn: '12345', section: '001', credits: 31 },
        { subject: 'ICS', courseNumber: '3110', title: 'Valid course', crn: '12346', section: '001', credits: 3 },
      ] });
    });
    const saves = await usePlanFixture(page, [semester()]);
    const planner = new PlannerPage(page);
    await planner.goto();

    const card = page.getByRole('region', { name: `Spring ${plannedYear}`, exact: true });
    await card.getByPlaceholder('Search courses...').fill('ICS 314');
    await card.getByRole('button', { name: 'Add ICS 314, CRN 12345', exact: true }).click();
    await expect(card.getByRole('alert')).toHaveText('This change contains course plan data that cannot be saved.');
    await expect(card.getByText('No courses planned for this semester yet.', { exact: true })).toBeVisible();
    await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
    expect(saves).toHaveLength(0);

    await card.getByPlaceholder('Search courses...').fill('ICS 311');
    await card.getByRole('button', { name: 'Add ICS 311, CRN 12346', exact: true }).click();
    await expect(card.getByRole('alert')).toHaveCount(0);
    await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
    await expect.poll(() => saves.at(-1)?.[0].courses.map((course) => course.code)).toEqual(['ICS 311']);
  });
});
