import { expect, test } from './fixtures/student';
import { useCourseFixtures } from './fixtures/courses';
import { AboutPage, CourseBrowserPage, CourseDetailsPage, LandingPage } from './pages/PublicPages';
import { PlannerPage } from './pages/PlannerPage';
import { UploadPage } from './pages/UploadPage';
import { FriendPage, FriendRequestsPage, FriendsPage } from './pages/FriendsPages';

test('landing page links to about', async ({ page }) => {
  const landing = new LandingPage(page);
  await landing.goto();
  await landing.openAbout();
  await new AboutPage(page).verifyAvailable();
});

test('course search opens the selected course details', async ({ page }) => {
  await useCourseFixtures(page);
  const browser = new CourseBrowserPage(page);
  await browser.goto();
  await browser.verifyCourses();
  await browser.searchAndOpenCourse();
  await new CourseDetailsPage(page).verifyAvailable();
});

test.describe('signed-in workflows', () => {
  test.beforeEach(async ({ signedIn }) => {
    test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  });

  test('planner adds a semester and adds and removes a course', async ({ page }) => {
    await useCourseFixtures(page);
    const planner = new PlannerPage(page);
    await planner.goto();
    await planner.addSemester();
    await planner.addAndRemoveCourse();
  });

  test('planner stops automatic save retries and offers a manual retry', async ({ page }) => {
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
    await expect(page.getByRole('status').filter({ hasText: 'Saving...' })).toHaveCount(0);
    await expect(page.locator('p[role="alert"]')).toHaveText('Unable to save your course plan. Please try again.');
    await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect.poll(() => saveRequests).toBe(8);
    await expect(page.getByRole('status').filter({ hasText: 'Saving...' })).toHaveCount(0);
    await expect(page.locator('p[role="alert"]')).toHaveText('Unable to save your course plan. Please try again.');
  });

  test('transcript upload converts and removes a fictional CSV', async ({ page }) => {
    const upload = new UploadPage(page);
    await upload.goto();
    await upload.uploadTranscript();
    await upload.removeTranscript();
  });

  test('transcript upload converts a fictional PDF', async ({ page }) => {
    const upload = new UploadPage(page);
    await upload.goto();
    await upload.uploadPdfTranscript();
  });

  test('friends form reports invalid codes and unavailable lookup', async ({ page }) => {
    const friends = new FriendsPage(page);
    await friends.goto();
    await friends.verifyLookupFeedback();
  });

  test('friend requests page displays and accepts incoming requests', async ({ page }) => {
    const requester = { id: 'requester-1', name: 'Riley Cruz', major: 'Computer Science' };
    await page.route('**/api/friends', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ json: { friendCode: '123456', friends: [], incoming: [requester], outgoing: [] } });
        return;
      }

      expect(route.request().postDataJSON()).toMatchObject({ action: 'accept', userId: requester.id });
      await route.fulfill({ json: { friends: [requester], incoming: [], outgoing: [] } });
    });

    const requests = new FriendRequestsPage(page);
    await requests.goto();
    await requests.verifyAvailable();
    await expect(page.getByText(requester.name, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(page.getByRole('status')).toContainText(`You and ${requester.name} are now friends.`);
    await expect(page.getByText('No incoming requests right now.', { exact: true })).toBeVisible();
  });

  test('development friend preview switches views and shares and revokes a plan', async ({ page }) => {
    const friend = new FriendPage(page);
    await friend.goto();
    await friend.compareAndShare();
  });
});
