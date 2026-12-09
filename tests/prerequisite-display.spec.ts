import { expect, test, type Page } from '@playwright/test';
import type { EligibilityHistory } from '../lib/eligibilityService';

async function mockCourse(page: Page, description: string, history: EligibilityHistory = { source: 'account', courses: [] }) {
  await page.route(/\/api\/courses(?:\?.*)?$/, async (route) => {
    await route.fulfill({ json: [{
      subject: 'ICS', courseNumber: '3140', title: 'Software Engineering I',
      description, crn: '12345', section: '001', credits: 3,
      attributes: [], instructors: [], meetings: [], seatsAvailable: 10,
      maximumEnrollment: 20, waitlistCount: 0,
    }] });
  });
  await page.route('**/api/eligibility/history', async (route) => {
    await route.fulfill({ json: history });
  });
  await page.route(/\/api\/subjects(?:\?.*)?$/, async (route) => {
    await route.fulfill({ json: ['ICS'] });
  });
}

test('course details display nested prerequisite groups and original wording', async ({ page }) => {
  const description = 'Software development. Pre: (ICS 211 or ECE 205) and (MATH 215 or 241 or 251A).';
  await mockCourse(page, description);
  await page.goto('/courses/ICS-314');
  const requirements = page.getByRole('heading', { name: 'Prerequisites', exact: true }).locator('..');
  await expect(requirements.getByText('Complete all 2 requirements', { exact: true })).toBeVisible();
  await expect(requirements.getByText('Choose one course', { exact: true })).toHaveCount(2);
  await expect(requirements.getByText('MATH 241', { exact: true })).toBeVisible();
  await expect(requirements.getByText('MATH 251A', { exact: true })).toBeVisible();
  await expect(requirements.getByTitle('Eligibility: Ineligible', { exact: true })).toBeVisible();
  await requirements.getByText('Original catalog description', { exact: true }).click();
  await expect(requirements.getByText(description, { exact: true })).toBeVisible();
});

test('course details preserve explicit corequisite departments', async ({ page }) => {
  await mockCourse(page, 'Software development. Corequisite: PHYS 170L.');
  await page.goto('/courses/ICS-314');
  const requirements = page.getByRole('heading', { name: 'Prerequisites', exact: true }).locator('..');
  const corequisiteLink = requirements.getByRole('link', { name: 'PHYS 170L', exact: true });
  await expect(corequisiteLink).toBeVisible();
  await expect(corequisiteLink.locator('..')).toHaveText('Must be taken in the same semester: PHYS 170L');
  await expect(requirements.getByTitle('Eligibility: Review required', { exact: true })).toBeVisible();
  await expect(requirements.getByText(/ICS PHYS/)).toHaveCount(0);
});

test('expanded course browse results explain eligibility', async ({ page }) => {
  await mockCourse(page, 'Software development. Pre: ICS 211.');
  await page.goto('/courses');
  await page.getByRole('button', { name: /ICS 314/ }).click();
  await expect(page.getByText('Your eligibility', { exact: true })).toBeVisible();
  await expect(page.getByText('Missing ICS 211', { exact: true })).toBeVisible();
});


test('prerequisite rows distinguish qualifying, missing, low-grade and in-progress courses', async ({ page }) => {
  await mockCourse(page, 'Software development. Pre: ICS 211 and (ICS 241 or ECE 362) and MATH 242 and ENG 100.', {
    source: 'account', courses: [
      { subject: 'ICS', courseNumber: '211', grade: 'F', status: 'completed' },
      { subject: 'ICS', courseNumber: '211', grade: 'B', status: 'completed' },
      { subject: 'ICS', courseNumber: '241', grade: null, status: 'in_progress' },
      { subject: 'MATH', courseNumber: '242', grade: 'D', status: 'completed' },
      { subject: 'ENG', courseNumber: '100', grade: 'CR', status: 'completed' },
    ],
  });
  await page.goto('/courses/ICS-314');
  const requirements = page.getByRole('heading', { name: 'Prerequisites', exact: true }).locator('..');
  for (const [course, status] of [['ICS 211', 'Completed'], ['ICS 241', 'In progress'], ['ECE 362', 'Not taken'], ['MATH 242', 'Grade too low'], ['ENG 100', 'Review required']]) {
    await expect(requirements.getByText(course, { exact: true }).locator('..').getByText(status, { exact: true })).toBeVisible();
  }
});

test('missing academic history is not shown as missing prerequisites', async ({ page }) => {
  await mockCourse(page, 'Software development. Pre: ICS 211.', { source: 'unavailable' });
  await page.goto('/courses/ICS-314');
  const requirements = page.getByRole('heading', { name: 'Prerequisites', exact: true }).locator('..');
  await expect(requirements.getByText('ICS 211', { exact: true })).toBeVisible();
  await expect(requirements.getByText('Not taken', { exact: true })).toHaveCount(0);
  await expect(requirements.getByText('Academic history is not available yet. Eligibility has not been checked.', { exact: true })).toBeVisible();
});

test('alternative prerequisite paths stay distinct', async ({ page }) => {
  await mockCourse(page, 'Software development. Pre: (ICS 211 and ICS 241) or (MATH 301 and MATH 372) or consent.');
  await page.goto('/courses/ICS-314');
  const requirements = page.getByRole('heading', { name: 'Prerequisites', exact: true }).locator('..');
  await expect(requirements.getByText('Complete any one of these options', { exact: true })).toBeVisible();
  await expect(requirements.getByText('Option 1', { exact: true })).toBeVisible();
  await expect(requirements.getByText('Option 2', { exact: true })).toBeVisible();
  await expect(requirements.getByText('Option 3', { exact: true })).toBeVisible();
});


test('alternative groups report progress by requirement rather than individual course count', async ({ page }) => {
  await mockCourse(page, 'Software development. Pre: (ICS 211 and (ICS 241 or ECE 362) and (MATH 216 or 242 or 252A)) or (MATH 301 and 372) or consent.', {
    source: 'account', courses: [
      { subject: 'ICS', courseNumber: '211', grade: 'B', status: 'completed' },
      { subject: 'ICS', courseNumber: '241', grade: null, status: 'in_progress' },
      { subject: 'MATH', courseNumber: '242', grade: 'B+', status: 'completed' },
    ],
  });
  await page.goto('/courses/ICS-314');
  const requirements = page.getByRole('heading', { name: 'Prerequisites', exact: true }).locator('..');
  await expect(requirements.getByText('2 of 3 met', { exact: true })).toBeVisible();
  await expect(requirements.getByText('0 of 2 met', { exact: true })).toBeVisible();
  await expect(requirements.getByText('Met', { exact: true })).toBeVisible();
  await expect(requirements.getByText('Approval needed', { exact: true })).toBeVisible();
  await expect(requirements.getByTitle('Eligibility: Expected to be eligible', { exact: true })).toBeVisible();
});


test('prerequisite links preserve semester and campus across departments', async ({ page }) => {
  await mockCourse(page, 'Software development. Pre: ICS 211 and (MATH 241 or 251A). Corequisite: PHYS 170L.');
  await page.goto('/courses/ICS-314?termCode=202710&campusCode=HIL&semester=Fall%202026');
  const requirements = page.getByRole('heading', { name: 'Prerequisites', exact: true }).locator('..');
  for (const [name, key] of [['ICS 211', 'ICS-211'], ['MATH 241', 'MATH-241'], ['MATH 251A', 'MATH-251A'], ['PHYS 170L', 'PHYS-170L']]) {
    const link = requirements.getByRole('link', { name, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', `/courses/${key}?termCode=202710&campusCode=HIL&semester=Fall+2026`);
  }
  await requirements.getByRole('link', { name: 'ICS 211', exact: true }).click();
  await expect(page).toHaveURL(/\/courses\/ICS-211\?termCode=202710&campusCode=HIL&semester=Fall\+2026$/);
});
