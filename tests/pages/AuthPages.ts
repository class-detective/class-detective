
import { expect, type Page } from '@playwright/test';
import type { Student } from '../fixtures/student';
import { BasePage } from './BasePage';

export class LoginPage extends BasePage {
  constructor(page: Page) {
    super(page, '/login', 'Log in to Class Detective');
  }

  async verifyAvailable() {
    await super.verifyAvailable();
    await expect(this.page.getByLabel('Email', { exact: true })).toBeVisible();
    await expect(this.page.getByLabel('Password', { exact: true })).toBeVisible();
    await expect(this.page.getByRole('button', { name: 'Log in', exact: true })).toBeEnabled();
  }

  async login(student: Student) {
    await expect(this.page.locator('form')).toHaveAttribute('data-hydrated', 'true');
    await this.page.getByLabel('Email', { exact: true }).fill(student.email);
    await this.page.getByLabel('Password', { exact: true }).fill(student.password);
    await this.page.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(this.page).toHaveURL(/\/$/);
    await expect(this.page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Dashboard', exact: true })).toBeVisible();
  }
}

export class SignupPage extends BasePage {
  constructor(page: Page) {
    super(page, '/signup', 'Sign up for Class Detective');
  }

  async verifyAvailable() {
    await super.verifyAvailable();
    for (const id of ['signup-full-name', 'signup-major', 'signup-email', 'signup-confirm-email', 'signup-password', 'signup-confirm-password']) {
      await expect(this.page.locator(`#${id}`)).toBeVisible();
    }
    await expect(this.page.getByRole('button', { name: 'Create account', exact: true })).toBeEnabled();
  }

  async register(student: Student) {
    await expect(this.page.locator('form')).toHaveAttribute('data-hydrated', 'true');
    await this.page.locator('#signup-full-name').fill(student.fullName);

    const majorInput = this.page.locator('#signup-major');
    await majorInput.fill(student.major);

    const majorOption = this.page.locator('#major-options').getByRole('option', {
      name: student.major,
      exact: true,
    });

    await expect(majorOption).toBeVisible();
    await majorOption.click();

    await this.page.locator('#signup-email').fill(student.email);
    await this.page.locator('#signup-confirm-email').fill(student.email);
    await this.page.locator('#signup-password').fill(student.password);
    await this.page.locator('#signup-confirm-password').fill(student.password);

    const [response] = await Promise.all([
      this.page.waitForResponse((response) =>
        new URL(response.url()).pathname === '/api/auth/register' &&
        response.request().method() === 'POST',
      { timeout: 30_000 }),
      this.page.getByRole('button', { name: 'Create account', exact: true }).click(),
    ]);

    expect(response.status(), 'Registration API should create the account').toBe(201);
    await expect(this.page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
  }
}

export class DashboardPage extends BasePage {
  constructor(page: Page) {
    super(page, '/dashboard', 'Your Dashboard');
  }

  async verifyProfile(student: Student) {
    await this.verifyAvailable();
    await expect(this.page.getByRole('heading', { name: student.fullName, exact: true })).toBeVisible();
    await expect(this.page.getByText(student.email, { exact: true })).toBeVisible();
    const profile = this.page.getByRole('region', { name: student.fullName, exact: true });
    await expect(profile.getByText(student.major, { exact: true })).toBeVisible();
  }

  async logout() {
    await this.page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Log out', exact: true }).click();
    await this.page.getByRole('dialog').getByRole('button', { name: 'Log out', exact: true }).click();
    await expect(this.page).toHaveURL(/\/$/);
    await expect(this.page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Login', exact: true })).toBeVisible();
    const response = await this.page.request.get('/api/auth/session');
    expect(response.status()).toBe(401);
  }
}
