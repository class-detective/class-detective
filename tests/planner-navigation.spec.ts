import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/student';
import { plannedYear, useCourseFixtures } from './fixtures/courses';
import { PlannerPage } from './pages/PlannerPage';

async function respondToPrompt(page: Page, action: () => Promise<unknown>, accept: boolean) {
  const dialogPromise = page.waitForEvent('dialog', { timeout: 10_000 }).then(async (dialog) => {
    const type = dialog.type();
    const message = dialog.message();
    if (accept) await dialog.accept();
    else await dialog.dismiss();
    return { type, message };
  });
  const [prompt] = await Promise.all([dialogPromise, action()]);
  return prompt;
}

test.describe('course plan loss prevention', () => {
  test.beforeEach(async ({ signedIn, page }) => {
    test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
    await useCourseFixtures(page);
  });

  test('planner warns while saving and allows navigation after saving', async ({ page }) => {
    let releaseSave = () => {};
    const saveGate = new Promise<void>((resolve) => { releaseSave = resolve; });
    let saveRequests = 0;

    await page.route('**/api/planner', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ json: { semesters: [] } });
        return;
      }

      saveRequests += 1;
      await saveGate;
      await route.fulfill({ json: route.request().postDataJSON() });
    });

    try {
      const planner = new PlannerPage(page);
      await planner.goto();
      await planner.addSemester();
      await expect.poll(() => saveRequests).toBe(1);
      await expect(page.getByText('Saving...', { exact: true })).toBeVisible();

      const dashboard = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Dashboard', exact: true });
      const navigationPrompt = await respondToPrompt(page, () => dashboard.click(), false);
      expect(navigationPrompt.type).toBe('confirm');
      expect(navigationPrompt.message).toContain('unsaved changes');
      await expect(page).toHaveURL(/\/planner$/);
      await expect(page.getByRole('heading', { name: `Spring ${plannedYear}`, exact: true })).toBeVisible();

      const reloadPrompt = await respondToPrompt(page, () => page.evaluate(() => {
        window.setTimeout(() => window.location.reload(), 0);
      }), false);
      expect(reloadPrompt.type).toBe('beforeunload');
      await expect(page.getByRole('heading', { name: `Spring ${plannedYear}`, exact: true })).toBeVisible();

      releaseSave();
      await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
      await dashboard.click();
      await expect(page).toHaveURL(/\/dashboard$/);
    } finally {
      releaseSave();
    }
  });

  test('planner protects unsaved changes after failed saves and permits confirmed navigation', async ({ page }) => {
    let saveRequests = 0;
    await page.route('**/api/planner', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ json: { semesters: [] } });
        return;
      }

      saveRequests += 1;
      await route.fulfill({ status: 500, json: { error: 'Unable to save your course plan. Please try again.' } });
    });

    const planner = new PlannerPage(page);
    await planner.goto();
    await planner.addSemester();
    await expect.poll(() => saveRequests).toBe(4);
    await expect(page.getByText('Unable to save your course plan. Please try again.', { exact: true })).toBeVisible();

    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('button', { name: 'Log out', exact: true }).click();
    const logout = page.getByRole('dialog', { name: 'Log out?' });
    const logoutPrompt = await respondToPrompt(page, () => logout.getByRole('button', { name: 'Log out', exact: true }).click(), false);
    expect(logoutPrompt.type).toBe('confirm');
    expect(logoutPrompt.message).toContain('unsaved changes');
    await expect(page).toHaveURL(/\/planner$/);
    expect((await page.request.get('/api/auth/session')).ok()).toBeTruthy();

    const dashboard = nav.getByRole('link', { name: 'Dashboard', exact: true });
    const navigationPrompt = await respondToPrompt(page, () => dashboard.click(), true);
    expect(navigationPrompt.type).toBe('confirm');
    expect(navigationPrompt.message).toContain('unsaved changes');
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});
