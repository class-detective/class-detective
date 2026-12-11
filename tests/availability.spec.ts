import { test } from './fixtures/student';
import { useCourseFixtures } from './fixtures/courses';
import { LandingPage, AboutPage, CourseBrowserPage, CourseDetailsPage } from './pages/PublicPages';
import { LoginPage, SignupPage, DashboardPage } from './pages/AuthPages';
import { PlannerPage } from './pages/PlannerPage';
import { UploadPage } from './pages/UploadPage';
import { FriendsPage, FriendPage } from './pages/FriendsPages';
import { addSharingFriend } from './fixtures/friends';

for (const [name, PageObject] of [
  ['landing', LandingPage], ['about', AboutPage], ['login', LoginPage], ['signup', SignupPage],
] as const) {
  test(`${name} page is available`, async ({ page }) => {
    const screen = new PageObject(page);
    await screen.goto();
    await screen.verifyAvailable();
  });
}

test('course browser is available with controlled course data', async ({ page }) => {
  await useCourseFixtures(page);
  const browser = new CourseBrowserPage(page);
  await browser.goto();
  await browser.verifyAvailable();
  await browser.verifyCourses();
});

test('course details are available with controlled course data', async ({ page }) => {
  await useCourseFixtures(page);
  const details = new CourseDetailsPage(page);
  await details.goto();
  await details.verifyAvailable();
});

test('dashboard displays authenticated account information', async ({ page, signedIn }) => {
  const dashboard = new DashboardPage(page);
  await dashboard.goto();
  await dashboard.verifyProfile(signedIn);
});

for (const [name, PageObject] of [
  ['planner', PlannerPage], ['transcript upload', UploadPage], ['friends', FriendsPage],
] as const) {
  test(`${name} page is available`, async ({ page, signedIn }) => {
    test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
    const screen = new PageObject(page);
    await screen.goto();
    await screen.verifyAvailable();
  });
}

test('individual friend page is available', async ({ page, playwright, baseURL, signedIn, createStudent }) => {
  test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  const friend = createStudent('Alex Availability');
  const friendSession = await playwright.request.newContext({ baseURL });
  try {
    await addSharingFriend(page, friendSession, friend);
    const screen = new FriendPage(page, friend.fullName);
    await screen.goto();
    await screen.verifyAvailable();
  } finally {
    await friendSession.dispose();
  }
});
