import { expect, test } from './fixtures/student';

// Course data comes from tests/fixtures/course-catalog.json (COURSE_CATALOG_FIXTURE in playwright.config.ts).
const transcriptCourse = (courseNumber: string, grade: string | null, status: 'completed' | 'in_progress') => ({
  term: 'Fall 2025', subject: 'ICS', courseNumber, title: `Fictional ICS ${courseNumber}`, level: 'Undergraduate', credits: 3, grade, status,
});
const transcript = (...courses: ReturnType<typeof transcriptCourse>[]) => ({ sourceType: 'csv', transcript: { schemaVersion: '1.0', courses } });

test('friends see only the classes they are both eligible for, after both opt in (#65)', async ({ page, playwright, baseURL, student, createStudent }) => {
  let subjectsUnavailable = false;
  await page.route(/\/api\/subjects\?/, (route) => subjectsUnavailable ? route.fulfill({ status: 500, json: { error: 'Unavailable' } }) : route.fulfill({ json: ['ICS', 'MATH'] }));
  await page.route('**/api/planner/terms', (route) => route.fulfill({ json: { terms: ['202730', '202710'], complete: true } }));
  const friendSession = await playwright.request.newContext({ baseURL });
  const strangerSession = await playwright.request.newContext({ baseURL });
  try {
    const first = await page.request.post('/api/auth/register', { data: student });
    const friendStudent = createStudent('Playwright Eligibility Friend');
    const second = await friendSession.post('/api/auth/register', { data: friendStudent });
    expect(first.status()).toBe(201);
    expect(second.status()).toBe(201);
    const { account: me } = await first.json();
    const { account: friend } = await second.json();
    expect((await strangerSession.post('/api/auth/register', { data: createStudent('Playwright Eligibility Stranger') })).status()).toBe(201);

    const myUrl = `/api/friends/${friend.id}/eligibility`;
    const friendUrl = `/api/friends/${me.id}/eligibility`;
    const search = `${myUrl}?termCode=202730&subjectCode=ICS`;

    // Only accepted friends can use it.
    expect((await page.request.get(myUrl)).status()).toBe(404);
    expect((await page.request.post('/api/friends', { data: { action: 'send', userId: friend.id } })).status()).toBe(200);
    expect((await friendSession.post('/api/friends', { data: { action: 'accept', userId: me.id } })).status()).toBe(200);
    expect((await strangerSession.get(myUrl)).status()).toBe(404);
    expect(await (await page.request.get(myUrl)).json()).toEqual({ sharing: false, friendSharing: false });
    expect(await (await page.request.get(search)).json()).toMatchObject({ status: 'not_sharing' });

    // I opt in on the friend page; the friend opts in too.
    await page.clock.install();
    await page.goto('/friends');
    await page.getByRole('link', { name: `View ${friendStudent.fullName}'s friend page` }).click();
    const section = page.getByRole('region', { name: 'Classes you can take together' });
    await expect(section.getByText('Neither of you is sharing eligibility yet.')).toBeVisible();
    await section.getByRole('button', { name: 'Share my eligibility' }).click();
    await expect(section.getByText(/You're sharing\..*hasn't shared/)).toBeVisible();
    await expect(section.getByRole('button', { name: 'Find classes' })).toHaveCount(0);
    expect(await (await friendSession.post(friendUrl, { data: { share: true } })).json()).toEqual({ sharing: true, friendSharing: true });

    // Without saved transcripts, the section says what is missing.
    await page.clock.fastForward(31_000);
    await expect(section.getByText(/both sharing eligibility/)).toBeVisible();
    await expect(section.getByRole('button', { name: 'Department', exact: true })).toHaveText('ICS');
    await section.getByRole('button', { name: 'Find classes' }).click();
    await expect(section.getByText(/Neither of you has saved a transcript yet/)).toBeVisible();

    // I passed ICS 111; my friend is still taking it.
    expect((await page.request.put('/api/transcript', { data: transcript(transcriptCourse('111', 'A', 'completed')) })).status()).toBe(200);
    expect((await friendSession.put('/api/transcript', { data: transcript(transcriptCourse('111', null, 'in_progress')) })).status()).toBe(200);

    await section.getByRole('button', { name: 'Find classes' }).click();
    const results = section.getByRole('list');
    await expect(section.getByText(/2 ICS classes in .* you can take together/)).toBeVisible();
    await expect(results.getByText('ICS 101', { exact: true })).toBeVisible();
    const selectedTerm = await section.getByLabel('Semester to search', { exact: true }).inputValue();
    const resultLink = results.getByRole('link', { name: /ICS 101/ });
    await expect(resultLink).toHaveAttribute('href', new RegExp(`^/courses/ICS-101\\?termCode=${selectedTerm}&campusCode=MAN&semester=`));
    await expect(results.getByRole('link', { name: /ICS 211/ })).toContainText('After current courses');
    for (const hidden of ['ICS 111', 'ICS 311', 'ICS 499']) await expect(results.getByText(hidden, { exact: true })).toHaveCount(0);

    await section.getByRole('button', { name: 'Clear results' }).click();
    await expect(results).toHaveCount(0);
    await section.getByRole('button', { name: 'Find classes' }).click();
    await expect(results).toBeVisible();
    await section.getByRole('button', { name: 'Department', exact: true }).click();
    await section.getByRole('searchbox', { name: 'Search departments' }).fill('VIET');
    await section.getByRole('button', { name: 'Search for VIET', exact: true }).click();
    await expect(section.getByRole('button', { name: 'Department', exact: true })).toHaveText('VIET');
    await expect(section.getByRole('button', { name: 'Find classes' })).toBeEnabled();
    await expect(results).toHaveCount(0);
    await section.getByRole('button', { name: 'Department', exact: true }).click();
    await section.getByRole('searchbox', { name: 'Search departments' }).fill('math');
    await section.getByRole('button', { name: 'MATH', exact: true }).click();
    await expect(results).toHaveCount(0);
    await section.getByRole('button', { name: 'Department', exact: true }).click();
    await section.getByRole('searchbox', { name: 'Search departments' }).fill('ics');
    await section.getByRole('button', { name: 'ICS', exact: true }).click();
    await section.getByRole('button', { name: 'Find classes' }).click();
    await expect(results).toBeVisible();
    subjectsUnavailable = true;
    await section.getByLabel('Semester to search', { exact: true }).selectOption(selectedTerm === '202730' ? '202710' : '202730');
    await expect(results).toHaveCount(0);
    await expect(section.getByRole('textbox', { name: 'Department code', exact: true })).toBeVisible();
    subjectsUnavailable = false;
    await section.getByRole('button', { name: 'retry', exact: true }).click();
    await expect(section.getByRole('button', { name: 'Department', exact: true })).toHaveText('ICS');

    // The response contains only matching courses, never grades or course history.
    const body = await (await page.request.get(search)).json();
    expect(body).toEqual({
      status: 'ready', sharing: true, friendSharing: true,
      courses: [
        { subject: 'ICS', courseNumber: '101', title: 'Fictional Digital Tools', status: 'eligible' },
        { subject: 'ICS', courseNumber: '211', title: 'Fictional Programming II', status: 'after_current' },
      ],
    });

    // Either student can stop sharing.
    expect(await (await friendSession.post(friendUrl, { data: { share: false } })).json()).toEqual({ sharing: false, friendSharing: true });
    expect(await (await page.request.get(search)).json()).toMatchObject({ status: 'not_sharing', friendSharing: false });
    await page.clock.fastForward(31_000);
    await expect(section.getByText(/hasn't shared their eligibility/)).toBeVisible();
    await expect(section.getByRole('list')).toHaveCount(0);

    // Removing the friend removes sharing; becoming friends again starts private.
    expect((await page.request.post('/api/friends', { data: { action: 'remove', userId: friend.id } })).status()).toBe(200);
    expect((await page.request.get(myUrl)).status()).toBe(404);
    expect((await page.request.post('/api/friends', { data: { action: 'send', userId: friend.id } })).status()).toBe(200);
    expect((await friendSession.post('/api/friends', { data: { action: 'accept', userId: me.id } })).status()).toBe(200);
    expect(await (await page.request.get(myUrl)).json()).toEqual({ sharing: false, friendSharing: false });
  } finally {
    await friendSession.dispose();
    await strangerSession.dispose();
  }
});

test('shared eligibility rejects bad input and signed-out requests', async ({ page, signedIn }) => {
  test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  const url = '/api/friends/00000000-0000-4000-8000-000000000000/eligibility';
  expect((await page.request.get(`${url}?termCode=2027&subjectCode=ICS`)).status()).toBe(400);
  expect((await page.request.get(`${url}?termCode=202730&subjectCode=ICS1`)).status()).toBe(400);
  expect((await page.request.post(url, { data: { share: 'yes' } })).status()).toBe(400);
  expect((await page.request.get(url)).status()).toBe(404);
  await page.context().clearCookies();
  expect((await page.request.get(url)).status()).toBe(401);
  expect((await page.request.post(url, { data: { share: true } })).status()).toBe(401);
});
