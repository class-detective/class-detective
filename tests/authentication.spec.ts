import { test, expect } from './fixtures/student';
import { DashboardPage, LoginPage, SignupPage } from './pages/AuthPages';

test('registration form creates an account and displays its profile', async ({ page, student }) => {
  try {
    const signup = new SignupPage(page);
    await signup.goto();
    await signup.register(student);
    await new DashboardPage(page).verifyProfile(student);
  } finally {
    await page.request.delete('/api/auth/session');
  }
});

test('login and logout work with an existing account', async ({ page, signedIn }) => {
  const session = await page.request.delete('/api/auth/session');
  expect(session.ok()).toBeTruthy();
  const login = new LoginPage(page);
  await login.goto();
  await login.login(signedIn);
  const dashboard = new DashboardPage(page);
  await dashboard.goto();
  await dashboard.verifyProfile(signedIn);
  await dashboard.logout();
  await page.goto('/dashboard');
  await login.verifyAvailable();
});

for (const path of ['/dashboard', '/planner', '/upload', '/friends', '/friends/alex-morgan--alex']) {
  test(`signed-out visitor to ${path} is redirected to login`, async ({ page }) => {
    await page.goto(path);
    await new LoginPage(page).verifyAvailable();
  });
}
