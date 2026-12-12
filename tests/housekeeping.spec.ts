import { expect, test } from './fixtures/student';
import { useCourseFixtures } from './fixtures/courses';
import type { SemesterPlan } from '../app/planner/types';

const planned: SemesterPlan = { term: 'Spring', year: 2027, courses: [{ status: 'scheduled', termCode: '202730', crn: '12346', section: '001', code: 'ICS 311', name: 'Algorithms', credits: 3, instructors: [], meetings: [] }] };
const transcript = (inProgress: boolean) => ({ sourceType: 'csv', transcript: { schemaVersion: '1.0', courses: ['211', '241'].map((courseNumber) => ({ term: 'Fall 2026', subject: 'ICS', courseNumber, title: `Fictional ICS ${courseNumber}`, level: 'Undergraduate', credits: 3, grade: inProgress && courseNumber === '241' ? null : 'A', status: inProgress && courseNumber === '241' ? 'in_progress' : 'completed' })) } });

test('profile editing validates changes and preserves account identity', async ({ page, signedIn, playwright, baseURL }) => {
  const guest = await playwright.request.newContext({ baseURL });
  try {
    const before = (await (await page.request.get('/api/auth/session')).json()).user;
    const friendsBefore = await (await page.request.get('/api/friends')).json();
    expect((await guest.patch('/api/auth/profile', { data: { fullName: 'Guest', major: 'Mathematics' } })).status()).toBe(401);
    for (const data of [{ fullName: ' ', major: 'Mathematics' }, { fullName: 'New Name', major: 'Invalid major' }, { fullName: 'New Name', major: 'Mathematics', userId: before.id }, { fullName: 'New Name', major: 'Mathematics', email: 'changed@example.test' }]) {
      expect((await page.request.patch('/api/auth/profile', { data })).status()).toBe(400);
    }
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'Edit profile' }).click();
    const form = page.getByRole('form', { name: 'Edit profile' });
    await expect(form.getByLabel('Display name')).toHaveValue(signedIn.fullName);
    await form.getByLabel('Display name').fill('  Updated   Student  ');
    const majorPicker = form.getByRole('button', { name: 'Major', exact: true });
    await expect(majorPicker).toHaveText(signedIn.major);
    await majorPicker.click();
    const search = form.getByRole('searchbox', { name: 'Search majors' });
    await expect(search).toBeFocused();
    await search.fill('nonexistent major');
    await expect(form.getByText('No majors found.')).toBeVisible();
    await search.press('Enter');
    await expect(form).toBeVisible();
    await search.press('Escape');
    await expect(majorPicker).toBeFocused();
    await expect(majorPicker).toHaveText(signedIn.major);
    await majorPicker.click();
    await search.fill('computer');
    await form.getByLabel('Display name').click();
    await expect(search).toHaveCount(0);
    await expect(majorPicker).toHaveText(signedIn.major);
    await majorPicker.click();
    await search.fill('  mAtHeM  ');
    await expect(form.getByRole('button', { name: 'Computer Science', exact: true })).toHaveCount(0);
    await form.getByRole('button', { name: 'Mathematics', exact: true }).click();
    await expect(majorPicker).toHaveText('Mathematics');
    await expect(search).toHaveCount(0);
    await form.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('heading', { name: 'Updated Student', exact: true })).toBeVisible();
    await expect(page.getByText('Profile updated.', { exact: true })).toBeVisible();
    const after = (await (await page.request.get('/api/auth/session')).json()).user;
    expect(after).toEqual({ ...before, fullName: 'Updated Student', major: 'Mathematics' });
    expect(await (await page.request.get('/api/friends')).json()).toEqual(friendsBefore);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Updated Student', exact: true })).toBeVisible();
    await expect(page.getByText('Mathematics', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Edit profile' }).click();
    await form.getByLabel('Display name').fill('Discard me');
    await majorPicker.click();
    await search.fill('computer engineering');
    await search.press('Enter');
    await expect(majorPicker).toHaveText('Computer Engineering');
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('heading', { name: 'Updated Student', exact: true })).toBeVisible();
    await expect(page.getByText('Mathematics', { exact: true })).toBeVisible();
  } finally { await guest.dispose(); }
});

test('course friend panel only exposes shared semester plans and mutual eligibility', async ({ page, student, createStudent, playwright, baseURL }) => {
  const other = await playwright.request.newContext({ baseURL });
  const stranger = await playwright.request.newContext({ baseURL });
  try {
    const first = await page.request.post('/api/auth/register', { data: student });
    const friendStudent = createStudent('Playwright Course Friend');
    const second = await other.post('/api/auth/register', { data: friendStudent });
    expect(first.status()).toBe(201); expect(second.status()).toBe(201);
    const { account: me } = await first.json();
    const { account: friend } = await second.json();
    const url = '/api/courses/friends?courseKey=ICS-311&termCode=202730&campusCode=MAN';
    const eligible = `${url}&mode=eligibility`;
    expect((await stranger.get(url)).status()).toBe(401);
    expect((await stranger.post('/api/auth/register', { data: createStudent('Playwright Course Stranger') })).status()).toBe(201);
    expect((await other.put('/api/planner', { data: { semesters: [planned] } })).status()).toBe(200);
    expect((await page.request.put('/api/transcript', { data: transcript(false) })).status()).toBe(200);
    expect((await other.put('/api/transcript', { data: transcript(true) })).status()).toBe(200);
    expect((await page.request.post('/api/friends', { data: { action: 'send', userId: friend.id } })).status()).toBe(200);
    expect(await (await page.request.get(url)).json()).toEqual({ friends: [], canCheckEligibility: false, eligibilityFriendIds: [] });
    expect((await other.post('/api/friends', { data: { action: 'accept', userId: me.id } })).status()).toBe(200);
    expect(await (await page.request.get(url)).json()).toEqual({ friends: [], canCheckEligibility: false, eligibilityFriendIds: [] });
    expect((await other.post(`/api/friends/${me.id}/plans`, { data: { semester: 'Spring 2027', share: true } })).status()).toBe(200);
    const shared = { id: friend.id, name: friendStudent.fullName, provisional: false, section: '001' };
    expect(await (await page.request.get(url)).json()).toEqual({ friends: [shared], canCheckEligibility: false, eligibilityFriendIds: [] });
    expect(await (await stranger.get(url)).json()).toEqual({ friends: [], canCheckEligibility: false, eligibilityFriendIds: [] });
    expect(await (await page.request.get(url.replace('202730', '202710'))).json()).toEqual({ friends: [], canCheckEligibility: false, eligibilityFriendIds: [] });
    expect((await page.request.get(url.replace('MAN', 'HIL'))).status()).toBe(400);
    expect((await other.post(`/api/friends/${me.id}/eligibility`, { data: { share: true } })).status()).toBe(200);
    expect(await (await page.request.get(eligible)).json()).toEqual({ friends: [], cachedAt: null });
    expect((await page.request.post(`/api/friends/${friend.id}/eligibility`, { data: { share: true } })).status()).toBe(200);
    expect(await (await page.request.get(eligible)).json()).toEqual({ friends: [{ id: friend.id, name: friendStudent.fullName, status: 'after_current' }], cachedAt: null });
    await useCourseFixtures(page);
    await page.clock.install();
    await page.goto('/courses/ICS-311?termCode=202730&campusCode=MAN');
    const panel = page.getByRole('region', { name: 'Your friends' });
    await expect(panel.getByText('Planning to take this course · Section 001')).toBeVisible();
    await expect(panel.getByRole('link', { name: friendStudent.fullName })).toHaveAttribute('href', `/friends/${friend.id}`);
    await panel.getByRole('button', { name: 'Check shared eligibility' }).click();
    await expect(panel.getByText('After current courses', { exact: true })).toBeVisible();
    expect((await other.post(`/api/friends/${me.id}/eligibility`, { data: { share: false } })).status()).toBe(200);
    expect(await (await page.request.get(eligible)).json()).toEqual({ friends: [], cachedAt: null });
    expect((await other.post(`/api/friends/${me.id}/plans`, { data: { semester: 'Spring 2027', share: false } })).status()).toBe(200);
    await page.clock.fastForward(61_000);
    await expect(panel.getByText('No friends have shared plans containing this course for this semester.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Check shared eligibility' })).toHaveCount(0);
    expect((await page.request.post('/api/friends', { data: { action: 'remove', userId: friend.id } })).status()).toBe(200);
    expect(await (await page.request.get(url)).json()).toEqual({ friends: [], canCheckEligibility: false, eligibilityFriendIds: [] });
  } finally { await other.dispose(); await stranger.dispose(); }
});
