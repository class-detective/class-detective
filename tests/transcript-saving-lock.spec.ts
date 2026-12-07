import type { Page, Route } from '@playwright/test';
import { expect, test } from './fixtures/student';
import { UploadPage } from './pages/UploadPage';

/** Holds the next request with this method to /api/transcript until release() is called. */
async function holdTranscriptRequest(page: Page, method: 'PUT' | 'DELETE') {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/transcript', async (route: Route) => {
    if (route.request().method() === method) await held;
    await route.continue();
  }, { times: 1 });
  return release;
}

test.describe('saving and removing a transcript cannot overlap (#108)', () => {
  test.beforeEach(async ({ signedIn }) => {
    test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  });

  test('while a save is in progress, nothing else can change the transcript', async ({ page }) => {
    const upload = new UploadPage(page);
    const savedPanel = page.getByRole('region', { name: 'Saved transcript' });
    await upload.goto();
    await upload.uploadPdfTranscript();
    await upload.saveToProfile();
    await upload.uploadTranscript();

    const release = await holdTranscriptRequest(page, 'PUT');
    await page.getByRole('button', { name: 'Replace saved transcript', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Saving…', exact: true })).toBeDisabled();
    await expect(savedPanel.getByRole('button', { name: 'Remove from profile', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Browse files', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Remove file', exact: true })).toBeDisabled();

    release();
    await expect(page.getByText('Saved to your profile.', { exact: true })).toBeVisible();
    await upload.verifySavedTranscript('transcript.csv', 'CSV');
    await expect(page.getByRole('button', { name: 'Browse files', exact: true })).toBeEnabled();
  });

  test('while a removal is in progress, files cannot be changed or saved', async ({ page }) => {
    const upload = new UploadPage(page);
    const savedPanel = page.getByRole('region', { name: 'Saved transcript' });
    await upload.goto();
    await upload.uploadPdfTranscript();
    await upload.saveToProfile();

    const release = await holdTranscriptRequest(page, 'DELETE');
    await savedPanel.getByRole('button', { name: 'Remove from profile', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove from profile', exact: true }).click();
    await expect(savedPanel.getByRole('button', { name: 'Removing…', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Browse files', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Remove file', exact: true })).toBeDisabled();

    release();
    await upload.verifyNoSavedTranscript();
    await expect(page.getByRole('button', { name: 'Save to my profile', exact: true })).toBeEnabled();
    expect((await (await page.request.get('/api/transcript')).json()).transcript).toBeNull();
  });
});
