import { expect, test } from './fixtures/student';
import { DashboardPage, LoginPage } from './pages/AuthPages';
import { UploadPage } from './pages/UploadPage';

const historyPath = '/academic-history';

const transcriptCsv = [
  'First Name,Last Name,StudentID,Institution,Semester,Course Subject,Course Number,Course Title,Course Level,Course Credits,Course Grade',
  'Demo,History,00000000,Test Institution,Fall 2024,ICS,111,Introduction to Computer Science,UG,3,A',
  'Demo,History,00000000,Test Institution,Fall 2026,ICS,314,Software Engineering I,UG,3,***',
  'Demo,History,00000000,Test Institution,Spring 2025,ICS,111,Introduction to Computer Science,UG,4,B',
  'Demo,History,00000000,Test Institution,Winter 2024/2025,ECON,130,Principles of Microeconomics,Transfer,3,CR',
].join('\n');

test('signed-out visitors to academic history are redirected to login', async ({ page }) => {
  await page.goto(historyPath);
  await new LoginPage(page).verifyAvailable();
});

test('academic history is available from the dashboard with an empty state', async ({ page, signedIn }) => {
  const dashboard = new DashboardPage(page);
  await dashboard.goto();
  await dashboard.verifyProfile(signedIn);
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Academic History', exact: true })).toHaveAttribute('href', '/academic-history');
  await page.getByRole('link', { name: 'View Academic History', exact: true }).click();
  await expect(page).toHaveURL(/\/academic-history$/);
  await expect(page.getByRole('heading', { name: 'Academic History', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No transcript saved yet' })).toBeVisible();
  await page.getByRole('link', { name: 'Upload transcript', exact: true }).click();
  await new UploadPage(page).verifyAvailable();
  await page.getByRole('link', { name: /View Academic History/ }).click();
  await expect(page).toHaveURL(/\/academic-history$/);
});

test('academic history displays saved courses by semester and reflects transcript removal', async ({ page, signedIn }) => {
  test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  const upload = new UploadPage(page);
  await upload.goto();
  const input = page.locator('input[type=file]');
  await expect(input).toHaveAttribute('data-hydrated', 'true');
  await input.setInputFiles({ name: 'fictional-history.csv', mimeType: 'text/csv', buffer: Buffer.from(transcriptCsv) });
  await expect(page.getByText('CSV converted', { exact: true })).toBeVisible();
  await upload.saveToProfile();

  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Dashboard', exact: true }).click();
  await page.getByRole('link', { name: 'View Academic History', exact: true }).click();
  await expect(page).toHaveURL(/\/academic-history$/);
  await expect(page.getByText('Showing 4 of 4 courses')).toBeVisible();
  const courses = page.getByRole('region', { name: 'Courses by Semester' });
  await expect(courses.getByRole('heading', { level: 3 })).toHaveText(['Fall 2026', 'Spring 2025', 'Winter 2024/2025', 'Fall 2024']);
  const summary = page.getByRole('region', { name: 'Academic summary' });
  await expect(summary.getByText('13', { exact: true })).toBeVisible();
  const recent = courses.getByRole('row').filter({ hasText: 'ICS 314' });
  await expect(recent).toContainText('Software Engineering I');
  await expect(recent.getByRole('link', { name: /ICS 314.*Software Engineering I/ })).toHaveAttribute('href', '/courses/ICS-314');
  await expect(courses.getByRole('row').filter({ hasText: 'ECON 130' }).getByRole('link')).toHaveCount(0);
  await expect(recent).toContainText('In progress');
  await expect(recent).toContainText('—');
  await expect(courses.getByRole('row').filter({ hasText: 'ECON 130' })).toContainText('Transfer');
  await expect(courses.getByRole('row').filter({ hasText: 'ECON 130' })).toContainText('CR');
  await expect(page.getByRole('main').getByText('Demo History', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('main').getByText('fictional-history.csv', { exact: true })).toHaveCount(0);

  await page.getByLabel('Search courses').fill('ICS 111');
  await expect(page.getByText('Showing 2 of 4 courses')).toBeVisible();
  await expect(courses.getByRole('row').filter({ hasText: 'ICS 111' })).toHaveCount(2);
  await page.getByLabel('Search courses').fill('ICS-111');
  await expect(page.getByText('Showing 2 of 4 courses')).toBeVisible();
  await page.getByLabel('Course status').selectOption('in_progress');
  await expect(page.getByText('No courses match your filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByLabel('Course status').selectOption('in_progress');
  await expect(page.getByText('Showing 1 of 4 courses')).toBeVisible();
  await expect(recent).toBeVisible();
  await page.reload();
  await expect(page.getByText('Showing 4 of 4 courses')).toBeVisible();

  await page.getByRole('link', { name: 'Upload new transcript', exact: true }).click();
  await upload.removeSavedTranscript();
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Dashboard', exact: true }).click();
  await page.getByRole('link', { name: 'View Academic History', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No transcript saved yet' })).toBeVisible();
  await expect(page.getByRole('main').getByText('ICS 314', { exact: true })).toHaveCount(0);
});

test('academic history offers a retry after a transcript API failure', async ({ page, signedIn }) => {
  test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  await page.route('**/api/transcript', (route) => route.fulfill({ status: 500, json: { error: 'Unable to load saved transcript.' } }));
  await page.goto(historyPath);
  await expect(page.getByRole('heading', { name: 'Unable to load academic history' })).toBeVisible();
  await page.unroute('**/api/transcript');
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No transcript saved yet' })).toBeVisible();
});
