import { expect, test } from './fixtures/student';
import { UploadPage } from './pages/UploadPage';

test.describe('saved transcripts', () => {
  test.beforeEach(async ({ signedIn }) => {
    test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  });

  test('a saved PDF transcript stays on the profile and feeds eligibility', async ({ page }) => {
    const upload = new UploadPage(page);
    await upload.goto();
    await upload.verifyNoSavedTranscript();
    await upload.uploadPdfTranscript();
    const [saveRequest] = await Promise.all([
      page.waitForRequest((request) => request.method() === 'PUT' && new URL(request.url()).pathname === '/api/transcript'),
      upload.saveToProfile(),
    ]);
    const payload = saveRequest.postDataJSON();
    expect(Object.keys(payload).sort()).toEqual(['sourceType', 'transcript']);
    expect(Object.keys(payload.transcript).sort()).toEqual(['courses', 'schemaVersion']);
    await upload.verifySavedTranscript('transcript.pdf', 'PDF');

    await page.reload();
    await upload.verifySavedTranscript('transcript.pdf', 'PDF');

    const saved = await (await page.request.get('/api/transcript')).json();
    expect(saved.transcript).toMatchObject({ sourceType: 'pdf', fileName: 'transcript.pdf' });
    expect(Object.keys(saved.transcript.transcript).sort()).toEqual(['courses', 'schemaVersion']);

    const history = await (await page.request.get('/api/eligibility/history')).json();
    expect(history.source).toBe('account');
    expect(history.courses).toContainEqual(expect.objectContaining({ subject: 'ICS', courseNumber: '435', status: 'in_progress' }));

    await upload.removeSavedTranscript();
    await page.reload();
    await upload.verifyNoSavedTranscript();
    expect((await (await page.request.get('/api/transcript')).json()).transcript).toBeNull();
  });

  test('saving a CSV transcript replaces a saved PDF transcript', async ({ page }) => {
    const upload = new UploadPage(page);
    await upload.goto();
    await upload.uploadPdfTranscript();
    await upload.saveToProfile();

    await upload.uploadTranscript();
    await expect(page.getByText('Saving replaces the transcript already on your profile.')).toBeVisible();
    await upload.saveToProfile('Replace saved transcript');
    await upload.verifySavedTranscript('transcript.csv', 'CSV');

    const saved = await (await page.request.get('/api/transcript')).json();
    expect(saved.transcript.sourceType).toBe('csv');
    expect(saved.transcript.transcript.courses).toContainEqual(expect.objectContaining({ subject: 'ICS', courseNumber: '111' }));
  });

  test('the transcript API rejects invalid data', async ({ page }) => {
    const invalid = await page.request.put('/api/transcript', {
      data: { sourceType: 'docx', fileName: 'transcript.docx', transcript: { schemaVersion: '1.0' } },
    });
    expect(invalid.status()).toBe(400);
    expect((await (await page.request.get('/api/transcript')).json()).transcript).toBeNull();
  });
});

test('the transcript API requires a signed-in student', async ({ request }) => {
  expect((await request.get('/api/transcript')).status()).toBe(401);
  expect((await request.put('/api/transcript', { data: {} })).status()).toBe(401);
  expect((await request.delete('/api/transcript')).status()).toBe(401);
});
