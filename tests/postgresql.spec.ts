import { createHash } from 'node:crypto';
import type { Client } from 'pg';
import { deleteTestAccounts, withTestDatabase } from './fixtures/database';
import { test as base, expect } from './fixtures/student';

const test = base.extend<{ database: Client }>({
  database: [async ({ baseURL }, provide) => {
    await withTestDatabase(baseURL, provide);
  }, { timeout: 45_000 }],
});

test('PostgreSQL preserves account details across independent login sessions', async ({ request, playwright, baseURL, student, database }) => {
  const freshSession = await playwright.request.newContext({ baseURL });

  try {
    const registration = await request.post('/api/auth/register', { data: student });
    expect(registration.status()).toBe(201);
    const { account } = await registration.json();
    expect(account.friendCode).toMatch(/^\d{6}$/);
    const profile = {
      id: account.id,
      email: student.email,
      fullName: student.fullName,
      major: student.major,
    };
    expect(account).toMatchObject(profile);

    const stored = await database.query(
      'SELECT "id", "email", "fullName", "major", "friendCode" FROM "User" WHERE "email" = $1',
      [student.email],
    );
    expect(stored.rows).toEqual([{ ...profile, friendCode: account.friendCode }]);

    const logout = await request.delete('/api/auth/session');
    expect(logout.status()).toBe(204);
    const signedOut = await freshSession.get('/api/auth/session');
    expect(signedOut.status()).toBe(401);

    const login = await freshSession.post('/api/auth/login', {
      data: { email: student.email, password: student.password },
    });
    expect(login.status()).toBe(200);
    const session = await freshSession.get('/api/auth/session');
    expect(session.status()).toBe(200);
    expect(await session.json()).toMatchObject({ user: profile });
  } finally {
    await freshSession.dispose();
  }
});

test('PostgreSQL assigns six-digit friend codes and persists friendship requests', async ({ request, playwright, baseURL, student, createStudent }) => {
  const secondSession = await playwright.request.newContext({ baseURL });

  try {
    const firstRegistration = await request.post('/api/auth/register', { data: student });
    expect(firstRegistration.status()).toBe(201);
    const { account: firstAccount } = await firstRegistration.json();

    const secondStudent = createStudent('Playwright Friend Student');
    const secondRegistration = await secondSession.post('/api/auth/register', { data: secondStudent });
    expect(secondRegistration.status()).toBe(201);
    const { account: secondAccount } = await secondRegistration.json();

    expect(firstAccount.friendCode).toMatch(/^\d{6}$/);
    expect(secondAccount.friendCode).toMatch(/^\d{6}$/);
    expect(secondAccount.friendCode).not.toBe(firstAccount.friendCode);

    const lookup = await request.post('/api/friends', {
      data: { action: 'find', code: secondAccount.friendCode },
    });
    expect(lookup.status()).toBe(200);
    expect(await lookup.json()).toMatchObject({
      student: { id: secondAccount.id },
      relationship: 'none',
    });

    const sent = await request.post('/api/friends', {
      data: { action: 'send', userId: secondAccount.id },
    });
    expect(sent.status()).toBe(200);
    expect((await sent.json()).outgoing.map(({ id }: { id: string }) => id)).toContain(secondAccount.id);

    const incoming = await secondSession.get('/api/friends');
    expect(incoming.status()).toBe(200);
    expect((await incoming.json()).incoming.map(({ id }: { id: string }) => id)).toContain(firstAccount.id);

    const accepted = await secondSession.post('/api/friends', {
      data: { action: 'accept', userId: firstAccount.id },
    });
    expect(accepted.status()).toBe(200);
    expect((await accepted.json()).friends.map(({ id }: { id: string }) => id)).toContain(firstAccount.id);

    const firstSnapshot = await request.get('/api/friends');
    expect((await firstSnapshot.json()).friends.map(({ id }: { id: string }) => id)).toContain(secondAccount.id);

    const removed = await request.post('/api/friends', {
      data: { action: 'remove', userId: secondAccount.id },
    });
    expect(removed.status()).toBe(200);
    expect((await removed.json()).friends).toEqual([]);
  } finally {
    await secondSession.dispose();
  }
});

test('PostgreSQL shares individual semester plans only with accepted friends and removes access', async ({ page, playwright, baseURL, student, createStudent, database }) => {
  const secondSession = await playwright.request.newContext({ baseURL });

  try {
    const firstRegistration = await page.request.post('/api/auth/register', { data: student });
    const secondStudent = createStudent('Playwright Shared Plan Friend');
    const secondRegistration = await secondSession.post('/api/auth/register', { data: secondStudent });
    expect(firstRegistration.status()).toBe(201);
    expect(secondRegistration.status()).toBe(201);
    const { account: firstAccount } = await firstRegistration.json();
    const { account: secondAccount } = await secondRegistration.json();

    expect((await page.request.post('/api/friends', {
      data: { action: 'send', userId: secondAccount.id },
    })).status()).toBe(200);
    expect((await secondSession.post('/api/friends', {
      data: { action: 'accept', userId: firstAccount.id },
    })).status()).toBe(200);

    const makePlan = (term: 'Spring' | 'Fall', year: number, courseCode: string, crn: string) => ({
      term,
      year,
      courses: [{
        status: 'scheduled',
        termCode: term === 'Fall' ? `${year + 1}10` : `${year}30`,
        crn,
        section: '001',
        code: courseCode,
        name: `${courseCode} example course`,
        credits: 3,
        instructors: [],
        meetings: [{
          days: 'M W F',
          startTime: '9:00 AM',
          endTime: '9:50 AM',
          startDate: `${year}-01-10`,
          endDate: `${year}-05-10`,
          building: 'Test Hall',
          room: '101',
          meetingType: 'Lecture',
        }],
      }],
    });
    const viewerPlan = makePlan('Fall', 2027, 'VIEWER 101', 'viewer-crn');
    const friendSharedPlan = makePlan('Spring', 2027, 'SHARED 201', 'friend-shared-crn');
    const friendPrivatePlan = makePlan('Fall', 2028, 'PRIVATE 202', 'friend-private-crn');
    expect((await page.request.put('/api/planner', { data: { semesters: [viewerPlan] } })).status()).toBe(200);
    expect((await secondSession.put('/api/planner', {
      data: { semesters: [friendSharedPlan, friendPrivatePlan] },
    })).status()).toBe(200);

    const plansUrl = `/api/friends/${secondAccount.id}/plans`;
    const privateSnapshot = await page.request.get(plansUrl);
    expect(privateSnapshot.status()).toBe(200);
    expect(await privateSnapshot.json()).toMatchObject({
      ownPlans: { 'Fall 2027': { courses: [{ code: 'VIEWER 101' }] } },
      sharedPlans: {},
      sharingPermissions: [],
    });
    expect((await page.request.post(plansUrl, {
      data: { semester: 'Spring 2027', share: true },
    })).status()).toBe(409);

    await page.goto('/friends');
    await page.getByRole('link', { name: `View ${secondStudent.fullName}'s friend page` }).click();
    await expect(page.getByRole('heading', { name: secondStudent.fullName, exact: true })).toBeVisible();
    await expect(page.getByText('Not shared with you.', { exact: true })).toBeVisible();
    await expect(page.getByText('PRIVATE 202')).toHaveCount(0);

    await page.getByLabel('Your semester plan', { exact: true }).selectOption('Fall 2027');
    await page.getByRole('button', { name: 'Share plan', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Share plan', exact: true }).click();
    await expect(page.getByText('Your Fall 2027 plan is now shared with Playwright.', { exact: true })).toBeVisible();
    const friendCanView = await secondSession.get(`/api/friends/${firstAccount.id}/plans`);
    expect(friendCanView.status()).toBe(200);
    expect(await friendCanView.json()).toMatchObject({
      sharedPlans: { 'Fall 2027': { courses: [{ code: 'VIEWER 101' }] } },
      sharingPermissions: [],
    });

    const shareOneSemester = await secondSession.post(`/api/friends/${firstAccount.id}/plans`, {
      data: { semester: 'Spring 2027', share: true },
    });
    expect(shareOneSemester.status()).toBe(200);
    await page.reload();
    await expect(page.getByRole('link', { name: /Course details for SHARED 201/ })).toHaveAttribute('href', '/courses/SHARED-201?termCode=202730&campusCode=MAN&semester=Spring+2027');
    await expect(page.getByText('PRIVATE 202')).toHaveCount(0);
    const selectivelyShared = await page.request.get(plansUrl);
    expect(await selectivelyShared.json()).toMatchObject({
      sharedPlans: { 'Spring 2027': { courses: [{ code: 'SHARED 201' }] } },
    });
    expect((await selectivelyShared.json()).sharedPlans['Fall 2028']).toBeUndefined();

    const storedShares = await database.query(
      `SELECT share."ownerId", share."semester"
       FROM "FriendPlanShare" AS share
       JOIN "Friendship" AS friendship ON friendship."id" = share."friendshipId"
       WHERE friendship."pairKey" = $1
       ORDER BY share."ownerId", share."semester"`,
      [[firstAccount.id, secondAccount.id].sort().join(':')],
    );
    expect(storedShares.rows).toHaveLength(2);
    expect(storedShares.rows).toContainEqual({ ownerId: firstAccount.id, semester: 'Fall 2027' });
    expect(storedShares.rows).toContainEqual({ ownerId: secondAccount.id, semester: 'Spring 2027' });

    expect((await secondSession.post(`/api/friends/${firstAccount.id}/plans`, {
      data: { semester: 'Spring 2027', share: false },
    })).status()).toBe(200);
    await page.reload();
    await expect(page.getByText('Not shared with you.', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /Course details for SHARED 201/ })).toHaveCount(0);

    await page.getByLabel('Your semester plan', { exact: true }).selectOption('Fall 2027');
    await page.getByRole('button', { name: 'Stop sharing', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Stop sharing', exact: true }).click();
    await expect(page.getByText('Sharing stopped for Fall 2027.', { exact: true })).toBeVisible();
    expect((await database.query(
      `SELECT 1
       FROM "FriendPlanShare" AS share
       JOIN "Friendship" AS friendship ON friendship."id" = share."friendshipId"
       WHERE friendship."pairKey" = $1`,
      [[firstAccount.id, secondAccount.id].sort().join(':')],
    )).rowCount).toBe(0);

    await page.getByLabel('Your semester plan', { exact: true }).selectOption('Fall 2027');
    await page.getByRole('button', { name: 'Share plan', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Share plan', exact: true }).click();
    await expect(page.getByText('Your Fall 2027 plan is now shared with Playwright.', { exact: true })).toBeVisible();
    expect((await page.request.put('/api/planner', { data: { semesters: [] } })).status()).toBe(200);
    expect((await page.request.put('/api/planner', { data: { semesters: [viewerPlan] } })).status()).toBe(200);

    const readdedSnapshot = await secondSession.get(`/api/friends/${firstAccount.id}/plans`);
    expect(readdedSnapshot.status()).toBe(200);
    expect((await readdedSnapshot.json()).sharedPlans).toEqual({});
    expect((await database.query(
      `SELECT 1
       FROM "FriendPlanShare" AS share
       JOIN "Friendship" AS friendship ON friendship."id" = share."friendshipId"
       WHERE friendship."pairKey" = $1`,
      [[firstAccount.id, secondAccount.id].sort().join(':')],
    )).rowCount).toBe(0);

    expect((await page.request.post(plansUrl, {
      data: { semester: 'Fall 2027', share: true },
    })).status()).toBe(200);
    const friendship = await database.query(
      'SELECT "id" FROM "Friendship" WHERE "pairKey" = $1',
      [[firstAccount.id, secondAccount.id].sort().join(':')],
    );
    expect(friendship.rowCount).toBe(1);
    expect((await database.query(
      'SELECT 1 FROM "FriendPlanShare" WHERE "friendshipId" = $1',
      [friendship.rows[0].id],
    )).rowCount).toBe(1);

    expect((await page.request.post('/api/friends', {
      data: { action: 'remove', userId: secondAccount.id },
    })).status()).toBe(200);
    expect((await page.request.get(plansUrl)).status()).toBe(404);
    expect((await database.query(
      'SELECT 1 FROM "FriendPlanShare" WHERE "friendshipId" = $1',
      [friendship.rows[0].id],
    )).rowCount).toBe(0);
  } finally {
    await secondSession.dispose();
  }
});

test('PostgreSQL rejects duplicate accounts and preserves the original profile', async ({ request, student, database }) => {
  const registration = await request.post('/api/auth/register', { data: student });
  expect(registration.status()).toBe(201);
  const { account } = await registration.json();

  const duplicate = await request.post('/api/auth/register', {
    data: { ...student, email: student.email.toUpperCase(), fullName: 'Duplicate Test Student' },
  });
  expect(duplicate.status()).toBe(409);

  const stored = await database.query(
    'SELECT "id", "email", "fullName", "major" FROM "User" WHERE LOWER("email") = $1',
    [student.email],
  );
  expect(stored.rows).toEqual([{
    id: account.id,
    email: student.email,
    fullName: student.fullName,
    major: student.major,
  }]);

  const logout = await request.delete('/api/auth/session');
  expect(logout.status()).toBe(204);
  const invalidLogin = await request.post('/api/auth/login', {
    data: { email: student.email, password: `${student.password}-incorrect` },
  });
  expect(invalidLogin.status()).toBe(401);
  const session = await request.get('/api/auth/session');
  expect(session.status()).toBe(401);
});

test('PostgreSQL stores hashed session tokens and revokes them on logout', async ({ request, playwright, baseURL, student, database }) => {
  const registration = await request.post('/api/auth/register', { data: student });
  expect(registration.status()).toBe(201);
  const { account } = await registration.json();
  const state = await request.storageState();
  const cookie = state.cookies.find(({ name }) => name === 'class_detective_session');
  if (!cookie) {
    throw new Error('Registration did not issue a session cookie.');
  }

  const tokenHash = createHash('sha256').update(cookie.value).digest('hex');
  const stored = await database.query(
    'SELECT "userId", "expiresAt" > NOW() AS "active" FROM "Session" WHERE "tokenHash" = $1',
    [tokenHash],
  );
  expect(stored.rows).toEqual([{ userId: account.id, active: true }]);

  const replay = await playwright.request.newContext({ baseURL, storageState: state });
  try {
    const active = await replay.get('/api/auth/session');
    expect(active.status()).toBe(200);
    const logout = await request.delete('/api/auth/session');
    expect(logout.status()).toBe(204);

    const revoked = await database.query(
      'SELECT 1 FROM "Session" WHERE "tokenHash" = $1',
      [tokenHash],
    );
    expect(revoked.rowCount).toBe(0);
    const rejected = await replay.get('/api/auth/session');
    expect(rejected.status()).toBe(401);
  } finally {
    await replay.dispose();
  }
});

test('PostgreSQL rejects invalid friendship actions and persists declined and canceled requests', async ({ request, playwright, baseURL, student, createStudent }) => {
  const recipient = await playwright.request.newContext({ baseURL });
  const outsider = await playwright.request.newContext({ baseURL });
  const anonymous = await playwright.request.newContext({ baseURL });

  try {
    const first = await request.post('/api/auth/register', { data: student });
    const second = await recipient.post('/api/auth/register', { data: createStudent('Playwright Friend Student') });
    const third = await outsider.post('/api/auth/register', { data: createStudent('Playwright Other Student') });
    expect(first.status()).toBe(201);
    expect(second.status()).toBe(201);
    expect(third.status()).toBe(201);
    const { account: senderAccount } = await first.json();
    const { account: recipientAccount } = await second.json();

    expect((await anonymous.get('/api/friends')).status()).toBe(401);
    expect((await anonymous.post('/api/friends', { data: { action: 'send', userId: recipientAccount.id } })).status()).toBe(401);
    expect((await request.post('/api/friends', { data: { action: 'find', code: senderAccount.friendCode } })).status()).toBe(400);
    expect((await request.post('/api/friends', { data: { action: 'send', userId: senderAccount.id } })).status()).toBe(400);

    const send = () => request.post('/api/friends', { data: { action: 'send', userId: recipientAccount.id } });
    expect((await send()).status()).toBe(200);
    expect((await send()).status()).toBe(409);
    expect((await request.post('/api/friends', { data: { action: 'accept', userId: recipientAccount.id } })).status()).toBe(409);
    expect((await outsider.post('/api/friends', { data: { action: 'accept', userId: senderAccount.id } })).status()).toBe(409);
    expect((await recipient.post('/api/friends', { data: { action: 'cancel', userId: senderAccount.id } })).status()).toBe(409);
    const pending = await recipient.get('/api/friends');
    expect(pending.status()).toBe(200);
    expect(await pending.json()).toMatchObject({ incoming: [{ id: senderAccount.id }], friends: [] });

    const declined = await recipient.post('/api/friends', { data: { action: 'decline', userId: senderAccount.id } });
    expect(declined.status()).toBe(200);
    expect(await declined.json()).toMatchObject({ incoming: [], friends: [] });
    expect((await send()).status()).toBe(200);
    const canceled = await request.post('/api/friends', { data: { action: 'cancel', userId: recipientAccount.id } });
    expect(canceled.status()).toBe(200);
    expect(await canceled.json()).toMatchObject({ outgoing: [], friends: [] });
    const final = await recipient.get('/api/friends');
    expect(final.status()).toBe(200);
    expect(await final.json()).toMatchObject({ incoming: [], outgoing: [], friends: [] });
  } finally {
    await Promise.all([recipient.dispose(), outsider.dispose(), anonymous.dispose()]);
  }
});

test('PostgreSQL test account cleanup cascades without deleting other accounts', async ({ request, playwright, baseURL, student, createStudent, database }) => {
  const otherStudent = createStudent('Playwright Friend Student');
  const other = await playwright.request.newContext({ baseURL });
  try {
    const first = await request.post('/api/auth/register', { data: student });
    const second = await other.post('/api/auth/register', { data: otherStudent });
    expect(first.status()).toBe(201);
    expect(second.status()).toBe(201);
    const { account } = await first.json();
    const { account: otherAccount } = await second.json();
    expect((await request.put('/api/planner', { data: { semesters: [] } })).status()).toBe(200);
    expect((await request.post('/api/friends', { data: { action: 'send', userId: otherAccount.id } })).status()).toBe(200);

    const relatedRows = async () => {
      const result = await database.query(
        `SELECT
          (SELECT count(*)::int FROM "User" WHERE "id" = $1) AS users,
          (SELECT count(*)::int FROM "Session" WHERE "userId" = $1) AS sessions,
          (SELECT count(*)::int FROM "CoursePlan" WHERE "userId" = $1) AS plans,
          (SELECT count(*)::int FROM "Friendship" WHERE "requesterId" = $1 OR "recipientId" = $1) AS friendships`,
        [account.id],
      );
      return result.rows[0];
    };
    expect(await relatedRows()).toEqual({ users: 1, sessions: 1, plans: 1, friendships: 1 });
    await deleteTestAccounts(database, [student.email]);
    expect(await relatedRows()).toEqual({ users: 0, sessions: 0, plans: 0, friendships: 0 });
    const remaining = await database.query('SELECT "id" FROM "User" WHERE "email" = $1', [otherStudent.email]);
    expect(remaining.rows).toEqual([{ id: otherAccount.id }]);
    expect((await other.get('/api/auth/session')).status()).toBe(200);
    expect((await request.get('/api/auth/session')).status()).toBe(401);
  } finally {
    await other.dispose();
  }
});
