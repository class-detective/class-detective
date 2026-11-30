import { expect, type Page } from '@playwright/test';

export class BasePage {
  constructor(protected readonly page: Page, readonly path: string, private readonly heading: string | RegExp) {}

  async goto() {
    const response = await this.page.goto(this.path);
    expect(response?.ok(), `Expected ${this.path} to return a successful response`).toBeTruthy();
  }

  async verifyAvailable() {
    await expect(this.page.getByRole('heading', { level: 1, name: this.heading, exact: true })).toBeVisible();
    await expect(this.page).toHaveURL((url) => url.pathname === this.path);
  }
}
