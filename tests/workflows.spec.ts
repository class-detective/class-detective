import { expect, test } from './fixtures/student';
import { plannedYear, useCourseFixtures } from './fixtures/courses';
import type { SemesterPlan } from '../app/planner/types';
import { AboutPage, CourseBrowserPage, CourseDetailsPage, LandingPage } from './pages/PublicPages';
import { PlannerPage } from './pages/PlannerPage';
import { UploadPage } from './pages/UploadPage';
import { FriendPage, FriendRequestsPage, FriendsPage } from './pages/FriendsPages';
import { addSharingFriend, makePlan } from './fixtures/friends';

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

  test('planner normalizes padded lab codes and opens course details', async ({ page }) => {
    await useCourseFixtures(page);
    const planner = new PlannerPage(page);
    await planner.goto();
    await planner.addSemester();

    const semester = page.getByRole('region', { name: `Spring ${plannedYear}`, exact: true });
    const search = semester.getByPlaceholder('Search courses...');
    await search.fill('ICS 310');
    await expect(semester.getByRole('link', { name: 'Course details for ICS 310 (opens in a new tab)', exact: true })).toHaveAttribute('href', `/courses/ICS-310?termCode=${plannedYear}30&campusCode=MAN&semester=Spring+${plannedYear}`);

    await search.fill('ICS 111L0');
    const labLink = semester.getByRole('link', { name: 'Course details for ICS 111L (opens in a new tab)', exact: true });
    await expect(labLink).toHaveAttribute('href', `/courses/ICS-111L?termCode=${plannedYear}30&campusCode=MAN&semester=Spring+${plannedYear}`);
    await semester.getByRole('button', { name: 'Add ICS 111L, CRN 12347', exact: true }).click();
    await expect(semester.getByRole('button', { name: 'Show planned information for ICS 111L', exact: true })).toBeVisible();
    await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();

    const saved = await page.request.get('/api/planner');
    expect(saved.ok()).toBeTruthy();
    const { semesters } = await saved.json() as { semesters: SemesterPlan[] };
    expect(semesters[0].courses[0].code).toBe('ICS 111L');
    semesters[0].courses[0].code = 'ICS 111L0';
    const legacy = await page.request.put('/api/planner', { data: { semesters } });
    expect(legacy.ok()).toBeTruthy();
    await page.reload();
    await expect(semester.getByRole('button', { name: 'Show planned information for ICS 111L', exact: true })).toBeVisible();
    await expect(labLink).toHaveAttribute('href', `/courses/ICS-111L?termCode=${plannedYear}30&campusCode=MAN&semester=Spring+${plannedYear}`);

    const href = await labLink.getAttribute('href');
    await page.goto(href!);
    await expect(page.getByRole('heading', { level: 1, name: /ICS 111L.*Fictional Computing Lab/ })).toBeVisible();
    await expect(page.getByRole('cell', { name: '12347', exact: true })).toBeVisible();
    await page.goto('/courses/ICS-111L0');
    await expect(page.getByRole('heading', { level: 1, name: /ICS 111L.*Fictional Computing Lab/ })).toBeVisible();
    await page.goto('/courses/ICS-310');
    await expect(page.getByRole('heading', { level: 1, name: /ICS 310.*Fictional Computing Course/ })).toBeVisible();
  });

  test('provisional planner links use the reference semester', async ({ page }) => {
    await useCourseFixtures(page);
    const referenceTerm = `${plannedYear}30`;
    const targetYear = plannedYear + 1;
    const targetTerm = `${targetYear}30`;
    const semesters: SemesterPlan[] = [{ term: 'Spring', year: targetYear, courses: [{
      status: 'provisional', termCode: targetTerm, referenceTermCode: referenceTerm,
      code: 'ICS 311', name: 'Algorithms', credits: 3, crn: null, section: null, instructors: [], meetings: [],
    }] }];
    await page.route('**/api/planner', async (route) => {
      await route.fulfill({ json: { semesters } });
    });
    await new PlannerPage(page).goto();
    const semester = page.getByRole('region', { name: `Spring ${targetYear}`, exact: true });
    const link = semester.getByRole('link', { name: 'Course details for ICS 311 (opens in a new tab)', exact: true });
    await expect(link).toHaveAttribute('href', `/courses/ICS-311?termCode=${referenceTerm}&campusCode=MAN&semester=Spring+${plannedYear}&plannedTermCode=${targetTerm}`);
    await semester.getByPlaceholder('Search courses...').fill('ICS 314');
    await expect(semester.getByRole('link', { name: 'Course details for ICS 314 (opens in a new tab)', exact: true })).toHaveAttribute('href', `/courses/ICS-314?termCode=${referenceTerm}&campusCode=MAN&semester=Spring+${plannedYear}&plannedTermCode=${targetTerm}`);
    await page.goto((await link.getAttribute('href'))!);
    await expect(page.getByText(`Planned for Spring ${targetYear}. Showing Spring ${plannedYear} as a reference.`, { exact: false })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: /ICS 311.*Algorithms/ })).toBeVisible();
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

  test('friend code stays hidden until explicitly revealed and resets on reload', async ({ page }) => {
    const response = await page.request.get('/api/friends');
    expect(response.ok()).toBeTruthy();
    const { friendCode } = await response.json();
    expect(friendCode).toMatch(/^\d{6}$/);
    await page.goto('/friends');
    const panel = page.getByRole('region', { name: 'Your friend code' });
    const show = panel.getByRole('button', { name: 'Show friend code' });
    const hide = panel.getByRole('button', { name: 'Hide friend code' });
    const copy = panel.getByRole('button', { name: 'Copy', exact: true });
    const code = panel.getByText(friendCode, { exact: true });
    await expect(show).toBeEnabled();
    await expect(code).toHaveCount(0);
    await expect(copy).toBeDisabled();
    await show.click();
    await expect(code).toBeVisible();
    await expect(copy).toBeEnabled();
    await hide.click();
    await expect(code).toHaveCount(0);
    await expect(copy).toBeDisabled();
    await show.click();
    await page.reload();
    await expect(show).toBeEnabled();
    await expect(code).toHaveCount(0);
    await expect(copy).toBeDisabled();
  });

  test('friends form reports invalid and unknown codes', async ({ page }) => {
    const friends = new FriendsPage(page);
    await friends.goto();
    await friends.verifyLookupFeedback();
  });

  test('friend requests page displays and accepts incoming requests', async ({ page }) => {
    const requester = { id: 'requester-1', name: 'Riley Cruz', major: 'Computer Science' };
    let incoming = false;
    let accepted = false;
    await page.clock.install();
    await page.route('**/api/friends', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ json: { friendCode: '123456', friends: accepted ? [requester] : [], incoming: incoming && !accepted ? [requester] : [], outgoing: [] } });
        return;
      }

      expect(route.request().postDataJSON()).toMatchObject({ action: 'accept', userId: requester.id });
      accepted = true;
      await route.fulfill({ json: { friends: [requester], incoming: [], outgoing: [] } });
    });

    const requests = new FriendRequestsPage(page);
    await requests.goto();
    await requests.verifyAvailable();
    await expect(page.getByText('No incoming requests right now.', { exact: true })).toBeVisible();
    incoming = true;
    await page.clock.fastForward(31_000);
    await expect(page.getByText(requester.name, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: `You and ${requester.name} are now friends.` })).toBeVisible();
    await expect(page.getByText('No incoming requests right now.', { exact: true })).toBeVisible();
  });

  test('friend page switches views and shares and revokes a plan', async ({ page, playwright, baseURL, createStudent }) => {
    const student = createStudent('Alex Workflow');
    const friendSession = await playwright.request.newContext({ baseURL });
    try {
      const account = await addSharingFriend(page, friendSession, student);
      await page.clock.install();
      await useCourseFixtures(page);
      await page.route('**/api/planner/terms', route => route.fulfill({ json: { terms: ['202730'], complete: true } }));
      expect((await page.request.put('/api/planner', { data: { semesters: [] } })).ok()).toBeTruthy();
      const friend = new FriendPage(page, student.fullName);
      await friend.goto();
      await friend.verifyAvailable();
      await expect(page.getByRole('button', { name: 'Refresh shared info' })).toBeEnabled();
      await expect(page.getByRole('heading', { name: 'Your planned courses', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: /Course details for ICS 311/ })).toHaveCount(0);
      const friendUrl = page.url();
      await page.getByRole('navigation').getByRole('link', { name: 'Planner', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Course Planner', exact: true })).toBeVisible();
      await page.locator('form').getByRole('combobox').selectOption('Spring');
      await page.getByPlaceholder('YYYY').fill('2027');
      await page.getByRole('button', { name: '+ Add Semester', exact: true }).click();
      const semester = page.getByRole('region', { name: 'Spring 2027', exact: true });
      await semester.getByPlaceholder('Search courses...').fill('ICS 314');
      await semester.getByRole('button', { name: 'Add ICS 314, CRN 12345', exact: true }).click();
      await expect(semester.getByRole('button', { name: 'Show planned information for ICS 314', exact: true })).toBeVisible();
      await expect(page.getByText('All changes saved', { exact: true })).toBeVisible();
      await page.getByRole('navigation').getByRole('link', { name: 'Friends', exact: true }).click();
      await page.getByRole('link', { name: `View ${student.fullName}'s friend page` }).click();
      await expect(page).toHaveURL(friendUrl);
      await expect(page.getByRole('link', { name: /Course details for ICS 314/ })).toBeVisible();
      await friend.compareAndShare();

      const early = (code: string, crn: string) => makePlan('Spring', 2027, code, crn).courses[0];
      const later = (code: string, crn: string, startTime: string, endTime: string) => {
        const course = early(code, crn);
        return { ...course, meetings: course.meetings.map(meeting => ({ ...meeting, startTime, endTime })) };
      };
      const myCourses = [early('ICS 311', 'mine-am'), later('ICS 314', 'mine-pm', '1:00 PM', '1:50 PM')];
      const friendCourses = [early('ICS 321', 'friend-am'), later('ICS 332', 'friend-pm', '1:00 PM', '1:50 PM')];
      const plan = (courses: ReturnType<typeof early>[]) => ({ term: 'Spring', year: 2027, courses });
      expect((await page.request.put('/api/planner', { data: { semesters: [plan(myCourses)] } })).ok()).toBeTruthy();
      expect((await friendSession.put('/api/planner', { data: { semesters: [plan(friendCourses)] } })).ok()).toBeTruthy();
      await page.clock.fastForward(31_000);
      await expect(page.getByRole('img', { name: /Shared downtime · Mon · .*190 min/ })).toBeVisible();
      const color = page.getByRole('button', { name: /Change schedule color for Shared downtime/i });
      await color.click();
      await page.getByRole('button', { name: 'Teal', exact: true }).click();
      await expect(color).toHaveAccessibleName(/Current color: Teal/);
      expect((await friendSession.put('/api/planner', { data: { semesters: [plan([...friendCourses, later('ICS 313', 'friend-mid', '11:00 AM', '11:50 AM')])] } })).ok()).toBeTruthy();
      await page.clock.fastForward(31_000);
      await expect(page.getByRole('link', { name: /Course details for ICS 313/ })).toBeVisible();
      await expect(page.getByRole('img', { name: /Shared downtime · Mon · .*190 min/ })).toHaveCount(0);
      await expect(page.getByRole('img', { name: /Shared downtime · Mon · .*70 min/ })).toHaveCount(2);
      await expect(color).toHaveAccessibleName(/Current color: Teal/);
      await expect(page.getByLabel('Semester to compare', { exact: true })).toHaveValue('Spring 2027');
      await expect(page.getByRole('button', { name: 'Both schedules', exact: true })).toHaveAttribute('aria-pressed', 'true');
      const { user } = await (await page.request.get('/api/auth/session')).json();
      expect((await friendSession.post(`/api/friends/${user.id}/plans`, { data: { semester: 'Spring 2027', share: false } })).ok()).toBeTruthy();
      await page.clock.fastForward(31_000);
      await expect(page.getByRole('link', { name: /Course details for ICS 313/ })).toHaveCount(0);
      await expect(page.getByText('Not shared with you.', { exact: true })).toBeVisible();
      expect((await page.request.get(`/api/friends/${account.id}/plans`)).ok()).toBeTruthy();
    } finally {
      await friendSession.dispose();
    }
  });
});
