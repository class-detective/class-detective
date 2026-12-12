import { expect, test, type Page } from '@playwright/test';

async function mockTerms(page: Page, springUnavailable = false) {
  await page.route(/\/api\/courses(?:\?.*)?$/, async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const term = params.get('termCode');
    const subject = params.get('subjectCode');
    if (springUnavailable && term === '202730') {
      await route.fulfill({ status: 500, json: { error: 'Simulated outage' } });
      return;
    }
    await route.fulfill({ json: term === '202710' && subject === 'ECE' ? [{
      subject: 'ECE', courseNumber: '3620', title: 'Discrete Math for Engineers',
      description: 'Fictional course response. Pre: MATH 242.', crn: '12345', section: '001', credits: 3,
      attributes: [], instructors: [], meetings: [], seatsAvailable: 10,
      enrollment: 10, maximumEnrollment: 20, waitlistCount: 0,
    }] : [] });
  });
}

test('missing course can be viewed in another semester without losing campus', async ({ page }) => {
  await mockTerms(page);
  await page.goto('/courses/ECE-362?termCode=202730&campusCode=HIL');
  await expect(page.getByText(/ECE 362 is not listed for Spring 2027 at UH Hilo/)).toBeVisible();
  await page.getByLabel('View semester').selectOption('202710');
  await expect(page).toHaveURL(/termCode=202710&campusCode=HIL&semester=Fall\+2026$/);
  await expect(page.getByRole('heading', { level: 1, name: /ECE 362.*Discrete Math/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'MATH 242', exact: true })).toHaveAttribute('href', '/courses/MATH-242?termCode=202710&campusCode=HIL&semester=Fall+2026');
  await page.goBack();
  await expect(page.getByLabel('View semester')).toHaveValue('202730');
  await expect(page.getByText(/ECE 362 is not listed for Spring 2027 at UH Hilo/)).toBeVisible();
});

test('reference semester details identify the planned semester', async ({ page }) => {
  await mockTerms(page);
  await page.goto('/courses/ECE-362?termCode=202710&campusCode=MAN&semester=Spring+2027&plannedTermCode=202830');
  await expect(page.getByText(/Planned for Spring 2028\. Showing Fall 2026 as a reference/)).toBeVisible();
  await expect(page.getByLabel('View semester')).toHaveValue('202710');
  await expect(page.getByRole('heading', { level: 1, name: /ECE 362.*Discrete Math/ })).toBeVisible();
  await expect(page.locator('dd').filter({ hasText: /^Fall 2026$/ })).toBeVisible();
  await expect(page.locator('dd').filter({ hasText: /^UH Mānoa$/ })).toBeVisible();
});

test('API failures remain distinct from unlisted courses and allow term changes', async ({ page }) => {
  await mockTerms(page, true);
  await page.goto('/courses/ECE-362?termCode=202730&campusCode=MAN');
  await expect(page.getByRole('alert').filter({ hasText: /couldn't load course information/ })).toBeVisible();
  await expect(page.getByText(/is not listed for/)).toHaveCount(0);
  await page.getByLabel('View semester').selectOption('202710');
  await expect(page.getByRole('heading', { level: 1, name: /ECE 362.*Discrete Math/ })).toBeVisible();
});
