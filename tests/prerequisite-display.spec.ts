import { expect, test, type Page } from '@playwright/test';

async function mockCourse(page: Page, description: string) {
  await page.route(/\/api\/courses(?:\?.*)?$/, async (route) => {
    await route.fulfill({ json: [{
      subject: 'ICS', courseNumber: '3140', title: 'Software Engineering I',
      description, crn: '12345', section: '001', credits: 3,
      attributes: [], instructors: [], meetings: [], seatsAvailable: 10,
      maximumEnrollment: 20, waitlistCount: 0,
    }] });
  });
  await page.route('**/api/eligibility/history', async (route) => {
    await route.fulfill({ json: { source: 'account', courses: [] } });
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
  await expect(requirements.getByText('All of the following', { exact: true })).toBeVisible();
  await expect(requirements.getByText('At least one of the following', { exact: true })).toHaveCount(2);
  await expect(requirements.getByText('MATH 241', { exact: true })).toBeVisible();
  await expect(requirements.getByText('MATH 251A', { exact: true })).toBeVisible();
  await expect(requirements.getByText('Ineligible', { exact: true })).toBeVisible();
  await requirements.getByText('Original catalog description', { exact: true }).click();
  await expect(requirements.getByText(description, { exact: true })).toBeVisible();
});

test('course details preserve explicit corequisite departments', async ({ page }) => {
  await mockCourse(page, 'Software development. Corequisite: PHYS 170L.');
  await page.goto('/courses/ICS-314');
  const requirements = page.getByRole('heading', { name: 'Prerequisites', exact: true }).locator('..');
  await expect(requirements.getByText('Must be taken in the same semester: PHYS 170L', { exact: true })).toBeVisible();
  await expect(requirements.getByText('Review required', { exact: true })).toBeVisible();
  await expect(requirements.getByText(/ICS PHYS/)).toHaveCount(0);
});

test('expanded course browse results explain eligibility', async ({ page }) => {
  await mockCourse(page, 'Software development. Pre: ICS 211.');
  await page.goto('/courses');
  await page.getByRole('button', { name: /ICS 314/ }).click();
  await expect(page.getByText('Your eligibility', { exact: true })).toBeVisible();
  await expect(page.getByText('Missing ICS 211', { exact: true })).toBeVisible();
});
