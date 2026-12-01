import { test } from './fixtures/student';
import { useCourseFixtures } from './fixtures/courses';
import { AboutPage, CourseBrowserPage, CourseDetailsPage, LandingPage } from './pages/PublicPages';
import { PlannerPage } from './pages/PlannerPage';
import { UploadPage } from './pages/UploadPage';
import { FriendPage, FriendsPage } from './pages/FriendsPages';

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

  test('development friend preview switches views and shares and revokes a plan', async ({ page }) => {
    const friend = new FriendPage(page);
    await friend.goto();
    await friend.compareAndShare();
  });
});
