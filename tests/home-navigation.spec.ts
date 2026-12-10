import { expect, test } from './fixtures/student';

test('signed-out home keeps About and Get started leads to signup', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByRole('link', { name: 'Sign Up', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'About', exact: true })).toHaveAttribute('href', '/about');
  await expect(page.getByRole('link', { name: 'Learn More', exact: true })).toHaveAttribute('href', '/about');
  await page.getByRole('link', { name: /Get started/i }).click();
  await expect(page).toHaveURL(/\/signup$/);
});

test('signed-in home hides navbar About, keeps Learn More and opens dashboard', async ({ page, signedIn }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByRole('link', { name: 'Dashboard', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'About', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Learn More', exact: true }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(nav.getByRole('link', { name: 'About', exact: true })).toHaveCount(0);
  await nav.getByRole('link', { name: 'Class Detective home' }).click();
  await page.getByRole('link', { name: /Get started/i }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: signedIn.fullName, exact: true })).toBeVisible();
});

test('Get started resolves the session at click time after logout', async ({ page, signedIn }) => {
  test.info().annotations.push({ type: 'test-account', description: signedIn.fullName });
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByRole('link', { name: 'Dashboard', exact: true })).toBeVisible();
  const signedInRedirect = await page.request.get('/get-started', { maxRedirects: 0 });
  expect(signedInRedirect.status()).toBe(303);
  expect(signedInRedirect.headers()['location']).toBe('/dashboard');
  expect(signedInRedirect.headers()['cache-control']).toContain('no-store');
  expect((await page.request.delete('/api/auth/session')).ok()).toBeTruthy();
  await page.getByRole('link', { name: /Get started/i }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(nav.getByRole('link', { name: 'About', exact: true })).toBeVisible();
});


test('home introduces course discovery, planning and collaboration', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Discover courses. Plan ahead. Succeed together.', exact: true })).toBeVisible();
  const features = page.getByRole('region', { name: 'Class Detective features' });
  for (const title of ['Discover Courses', 'Plan Ahead', 'Plan Together']) {
    await expect(features.getByRole('heading', { name: title, exact: true })).toBeVisible();
  }
  await expect(features.getByText('Compare schedules and discover classes to take with friends.', { exact: true })).toBeVisible();
});

test('navbar shows only incoming requests, updates after accepting, and keeps Friends after Academic History', async ({ page, student, createStudent, playwright, baseURL }) => {
  const other = await playwright.request.newContext({ baseURL });
  try {
    expect((await page.request.get('/api/friends/incoming-count')).status()).toBe(401);
    const meResponse = await page.request.post('/api/auth/register', { data: student });
    const friendResponse = await other.post('/api/auth/register', { data: createStudent('Navbar Request Sender') });
    expect(meResponse.status()).toBe(201);
    expect(friendResponse.status()).toBe(201);
    const { account: me } = await meResponse.json();
    expect((await other.post('/api/friends', { data: { action: 'send', userId: me.id } })).ok()).toBeTruthy();
    expect(await (await page.request.get('/api/friends/incoming-count')).json()).toEqual({ count: 1 });
    expect(await (await other.get('/api/friends/incoming-count')).json()).toEqual({ count: 0 });
    await page.goto('/friends/requests');
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav.getByTestId('navbar-friend-requests')).toHaveText('1');
    expect(await nav.locator('a[href="/academic-history"], a[href="/friends"]').evaluateAll(links => links.map(link => link.getAttribute('href')))).toEqual(['/academic-history', '/friends']);
    await page.getByRole('region', { name: 'Incoming requests' }).getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(nav.getByTestId('navbar-friend-requests')).toHaveCount(0);
    expect(await (await page.request.get('/api/friends/incoming-count')).json()).toEqual({ count: 0 });
  } finally { await other.dispose(); }
});
