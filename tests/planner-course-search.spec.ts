import { expect, test } from './fixtures/student';
import { plannedYear, useCourseFixtures } from './fixtures/courses';
import { PlannerPage } from './pages/PlannerPage';
import type { SemesterPlan } from '../app/planner/types';

test('planner department dropdown supports course numbers, titles and pasted full codes', async ({ page, signedIn }) => {
  test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  await useCourseFixtures(page);
  const planner = new PlannerPage(page);
  await planner.goto();
  await planner.addSemester();
  const card = page.getByRole('region', { name: `Spring ${plannedYear}`, exact: true });
  const department = card.getByRole('button', { name: 'Department', exact: true });
  const search = card.getByRole('searchbox', { name: 'Course number or title' });
  const departmentSearch = card.getByRole('searchbox', { name: 'Search departments' });
  const available = card.getByRole('group', { name: 'Available departments' });
  async function selectDepartment(code: string) {
    await department.click();
    await departmentSearch.fill(code.toLowerCase());
    await available.getByRole('button', { name: code || 'Select a department', exact: true }).click();
  }
  const course = (code: string) => card.getByRole('link', { name: `Course details for ${code} (opens in a new tab)`, exact: true });
  await search.fill('314');
  await expect(card.getByText(/Select a department to search by number or title/)).toBeVisible();
  await department.click();
  await expect(departmentSearch).toBeFocused();
  await departmentSearch.fill('not-a-department');
  await expect(available.getByText('No departments found.')).toBeVisible();
  await departmentSearch.fill('ic');
  await expect(available.getByRole('button', { name: 'ICS', exact: true })).toBeVisible();
  await expect(available.getByRole('button', { name: 'MATH', exact: true })).toHaveCount(0);
  await departmentSearch.press('Enter');
  await expect(department).toHaveText('ICS');
  await expect(department).toBeFocused();
  await expect(search).toHaveValue('314');
  await expect(course('ICS 314')).toBeVisible();
  await expect(course('ICS 311')).toHaveCount(0);
  await search.fill('algorithms');
  await expect(course('ICS 311')).toBeVisible();
  await expect(course('ICS 314')).toHaveCount(0);
  await department.click();
  await departmentSearch.fill('math');
  await departmentSearch.press('Escape');
  await expect(department).toHaveText('ICS');
  await expect(departmentSearch).toHaveCount(0);
  await expect(search).toHaveValue('algorithms');
  await selectDepartment('MATH');
  await expect(search).toHaveValue('');
  await expect(course('ICS 311')).toHaveCount(0);
  await selectDepartment('ICS');
  await card.getByRole('button', { name: 'Browse all courses in department' }).click();
  await expect(course('ICS 311')).toBeVisible();
  await selectDepartment('');
  await search.fill('ICS 314');
  await expect(course('ICS 314')).toBeVisible();
  await card.getByRole('button', { name: 'Add ICS 314, CRN 12345', exact: true }).click();
  await expect(card.getByRole('button', { name: 'Show planned information for ICS 314' })).toBeVisible();
});

test('provisional planner loads reference departments and supports manual fallback and retry', async ({ page, signedIn }) => {
  test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  await useCourseFixtures(page);
  const reference = `${plannedYear}30`;
  const targetYear = plannedYear + 1;
  const semesters: SemesterPlan[] = [{ term: 'Spring', year: targetYear, courses: [] }];
  await page.route('**/api/planner', (route) => route.fulfill({ json: { semesters } }));
  const terms: (string | null)[] = [];
  let fail = true;
  await page.route(/\/api\/subjects(?:\?.*)?$/, (route) => {
    terms.push(new URL(route.request().url()).searchParams.get('termCode'));
    return fail ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: ['ICS'] });
  });
  await new PlannerPage(page).goto();
  const card = page.getByRole('region', { name: `Spring ${targetYear}`, exact: true });
  const manual = card.getByLabel('Department code');
  await manual.fill('ICS');
  await card.getByRole('searchbox', { name: 'Course number or title' }).fill('software engineering');
  await expect(card.getByRole('link', { name: 'Course details for ICS 314 (opens in a new tab)', exact: true })).toHaveAttribute('href', new RegExp(`termCode=${reference}.*plannedTermCode=${targetYear}30`));
  fail = false;
  await card.getByRole('button', { name: 'retry loading departments' }).click();
  await expect(card.getByRole('button', { name: 'Department', exact: true })).toHaveText('ICS');
  expect(terms).toEqual([reference, reference]);
});

test('Course Details opens Planner with a course search without modifying the saved plan', async ({ page, signedIn }) => {
  test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  await useCourseFixtures(page);
  const termCode = `${plannedYear}30`;
  const before = [{ term: 'Spring', year: plannedYear, courses: [] }];
  expect((await page.request.put('/api/planner', { data: { semesters: before } })).ok()).toBeTruthy();
  await page.goto(`/courses/ICS-314?termCode=${termCode}&campusCode=MAN`);
  await page.getByRole('link', { name: /Open in Planner/ }).click();
  const card = page.getByRole('region', { name: `Spring ${plannedYear}`, exact: true });
  await expect(card.getByRole('searchbox', { name: 'Course number or title' })).toHaveValue('ICS 314');
  await expect(card.getByRole('button', { name: 'Department', exact: true })).toHaveText('ICS');
  await expect(card.getByRole('link', { name: 'Course details for ICS 314 (opens in a new tab)' })).toBeVisible();
  expect((await (await page.request.get('/api/planner')).json()).semesters).toEqual(before);
});

test('opening an unplanned semester preselects the form but does not create a plan automatically', async ({ page, signedIn }) => {
  test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  await useCourseFixtures(page);
  await page.goto(`/planner?termCode=${plannedYear}30&course=ICS+314`);
  await expect(page.getByLabel('Year', { exact: true })).toHaveValue(String(plannedYear));
  await expect(page.getByText(`Add Spring ${plannedYear} to search for ICS 314. Nothing is added until you confirm.`)).toBeVisible();
  expect((await (await page.request.get('/api/planner')).json()).semesters).toEqual([]);
  await page.getByRole('button', { name: '+ Add Semester' }).click();
  await expect(page.getByRole('searchbox', { name: 'Course number or title' })).toHaveValue('ICS 314');
});
