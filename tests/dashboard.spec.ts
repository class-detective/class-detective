import { expect, test } from './fixtures/student';
import type { SemesterPlan } from '../app/planner/types';

const course = {
  term: 'Fall 2026', subject: 'ICS', courseNumber: '111', title: 'Introduction to Computer Science',
  level: 'Undergraduate', credits: 3, grade: 'A', status: 'completed',
};
const transcript = {
  schemaVersion: '1.0',
  student: { firstName: 'Fictional', lastName: 'Transcript Owner', studentId: '00000000' },
  institution: 'Test Institution',
  courses: [
    { ...course, term: 'Spring 2025', subject: 'MATH', courseNumber: '140', title: 'Precalculus' },
    course,
    { ...course, courseNumber: '211', title: 'Introduction to Computer Science II', grade: null, status: 'in_progress' },
  ],
};
const semesters: SemesterPlan[] = [{
  term: 'Spring', year: 2027,
  courses: [{
    status: 'provisional', termCode: '202730', referenceTermCode: '202630', crn: null, section: null,
    code: 'ICS 311', name: 'Algorithms', credits: 4, instructors: [], meetings: [],
  }],
}];

const friend = { id: 'dashboard-friend-1', name: 'Fictional Dashboard Friend', major: 'Computer Science' };
const requester = { id: 'dashboard-requester-1', name: 'Fictional Pending Friend', major: 'Mathematics' };

test.describe('live dashboard', () => {
  test.beforeEach(async ({ signedIn }) => {
    test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  });

  test('new accounts show empty states and navigation links', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.getByText('Major', { exact: true })).toBeVisible();
    await expect(page.getByText('Field of Study', { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('dashboard-stat-completed-courses')).toHaveText('0');
    await expect(page.getByTestId('dashboard-stat-friends')).toHaveText('0');
    await expect(page.getByTestId('dashboard-stat-saved-semester-plans')).toHaveText('0');
    const history = page.getByRole('region', { name: 'Completed Courses', exact: true });
    await expect(history).toContainText('No transcript saved yet.');
    await expect(history.getByRole('link', { name: 'Upload transcript', exact: true })).toHaveAttribute('href', '/upload');
    await expect(history.getByRole('link', { name: 'View Academic History', exact: true })).toHaveAttribute('href', '/academic-history');
    const social = page.getByRole('region', { name: 'Friends & Shared Plans' });
    await expect(social).toContainText("You haven't added any friends yet.");
    await expect(social.getByRole('link', { name: 'View friends' })).toHaveAttribute('href', '/friends');
    await expect(social.getByRole('link', { name: 'Friend requests' })).toHaveAttribute('href', '/friends/requests');
    const plans = page.getByRole('region', { name: 'Saved Semester Plans' });
    await expect(plans).toContainText('No saved semester plans yet.');
    await expect(plans.getByRole('link', { name: 'Open planner' })).toHaveAttribute('href', '/planner');
    await expect(page.getByRole('region', { name: 'Academic summary' })).toHaveCount(0);
    await expect(history.getByTestId('dashboard-stat-completed-courses')).toHaveText('0');
    await expect(social.getByTestId('dashboard-stat-friends')).toHaveText('0');
    await expect(plans.getByTestId('dashboard-stat-saved-semester-plans')).toHaveText('0');
    await expect(history.getByRole('link').first()).toHaveText('Upload transcript');
    await expect(history.getByRole('link', { name: 'View Academic History' })).toHaveClass(/bg-\[#21833c\]/);
    await expect(history.getByRole('link', { name: 'Upload transcript' })).not.toHaveClass(/bg-\[#21833c\]/);
  });

  test('saved transcript and planner data populate the dashboard and reflect removal', async ({ page }) => {
    try {
      const savedTranscript = await page.request.put('/api/transcript', {
        data: { sourceType: 'csv', fileName: 'fictional-transcript.csv', transcript },
      });
      expect(savedTranscript.ok()).toBeTruthy();
      expect((await page.request.put('/api/planner', { data: { semesters } })).ok()).toBeTruthy();
      await page.goto('/dashboard');
      const history = page.getByRole('region', { name: 'Completed Courses', exact: true });
      await expect(page.getByTestId('dashboard-stat-completed-courses')).toHaveText('2');
      await expect(history.getByRole('listitem')).toHaveCount(2);
      await expect(history.getByRole('listitem').first()).toContainText('ICS 111');
      await expect(history.getByRole('link', { name: /ICS 111/ })).toHaveAttribute('href', '/courses/ICS-111');
      await expect(history.getByRole('listitem').last()).toContainText('MATH 140');
      await expect(history).toContainText('1 course in progress');
      await expect(history.getByText('ICS 211', { exact: true })).toHaveCount(0);
      await expect(history.getByText('Fictional Transcript Owner', { exact: true })).toHaveCount(0);
      await expect(history.getByRole('link', { name: 'Upload new transcript' })).toHaveAttribute('href', '/upload');
      const plans = page.getByRole('region', { name: 'Saved Semester Plans' });
      await expect(page.getByTestId('dashboard-stat-saved-semester-plans')).toHaveText('1');
      await expect(plans.getByRole('listitem')).toContainText('Spring 2027');
      await expect(plans.getByRole('link', { name: /Spring 2027/ })).toHaveAttribute('href', '/planner?termCode=202730');
      await expect(plans.getByRole('listitem')).toContainText('1 course · 4 planned credits');
      expect((await page.request.delete('/api/transcript')).ok()).toBeTruthy();
      expect((await page.request.put('/api/planner', { data: { semesters: [] } })).ok()).toBeTruthy();
      await page.reload();
      await expect(page.getByTestId('dashboard-stat-completed-courses')).toHaveText('0');
      await expect(page.getByTestId('dashboard-stat-saved-semester-plans')).toHaveText('0');
      await expect(history).toContainText('No transcript saved yet.');
      await expect(plans).toContainText('No saved semester plans yet.');
    } finally {
      await page.request.delete('/api/transcript');
      await page.request.put('/api/planner', { data: { semesters: [] } });
    }
  });

  test('friend preview counts only accepted friendships and links to requests', async ({ page }) => {
    await page.route('**/api/friends', (route) => route.fulfill({ json: {
      friendCode: '123456', friends: [friend], incoming: [requester], outgoing: [],
    } }));
    await page.goto('/dashboard');
    const social = page.getByRole('region', { name: 'Friends & Shared Plans' });
    await expect(page.getByTestId('dashboard-stat-friends')).toHaveText('1');
    await expect(social.getByRole('listitem')).toHaveCount(1);
    await expect(social.getByRole('listitem')).toContainText(friend.name);
    await expect(social.getByRole('link', { name: friend.name })).toHaveAttribute('href', `/friends/fictional-dashboard-friend--${friend.id}`);
    await expect(social.getByRole('listitem')).toContainText(friend.major);
    await expect(social.getByText(requester.name, { exact: true })).toHaveCount(0);
    await expect(social.getByRole('link', { name: 'Friend requests (1)' })).toHaveAttribute('href', '/friends/requests');
    await expect(social).toContainText('Manage semester-plan sharing from each friend');
  });

  test('an unavailable section does not show a false zero and can retry independently', async ({ page }) => {
    await page.route('**/api/transcript', (route) => route.fulfill({ status: 500, json: { error: 'Unavailable' } }));
    await page.goto('/dashboard');
    const history = page.getByRole('region', { name: 'Completed Courses', exact: true });
    await expect(history.getByRole('alert')).toHaveText('Unable to load academic history.');
    await expect(page.getByTestId('dashboard-stat-completed-courses')).toHaveText('—');
    await expect(page.getByTestId('dashboard-stat-friends')).toHaveText('0');
    await expect(page.getByTestId('dashboard-stat-saved-semester-plans')).toHaveText('0');
    await page.unroute('**/api/transcript');
    await history.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('dashboard-stat-completed-courses')).toHaveText('0');
    await expect(history).toContainText('No transcript saved yet.');
  });
});
