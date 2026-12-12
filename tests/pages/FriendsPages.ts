import { expect, type Page } from '@playwright/test';
import { BasePage } from './BasePage';

export class FriendsPage extends BasePage {
  constructor(page: Page) {
    super(page, '/friends', 'Your Friends');
  }

  async verifyAvailable() {
    await super.verifyAvailable();
    await expect(this.page.getByRole('heading', { name: 'Add a friend', exact: true })).toBeVisible();
    await expect(this.page.getByRole('heading', { name: 'Your friend code', exact: true })).toBeVisible();
  }

  async verifyLookupFeedback() {
    await this.page.getByRole('textbox', { name: 'Friend code', exact: true }).fill('ABC');
    await this.page.getByRole('button', { name: 'Find friend', exact: true }).click();
    await expect(this.page.getByRole('alert').filter({ hasText: 'Enter a valid six-digit friend code.' })).toBeVisible();
    await this.page.route('**/api/friends', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.continue();
        return;
      }
      expect(route.request().postDataJSON()).toMatchObject({ action: 'find', code: '987654' });
      await route.fulfill({ status: 404, json: { error: 'No student found with that friend code. Check the code and try again.', code: 'not_found' } });
    });
    await this.page.getByRole('textbox', { name: 'Friend code', exact: true }).fill('987654');
    await this.page.getByRole('button', { name: 'Find friend', exact: true }).click();
    await expect(this.page.getByRole('alert').filter({ hasText: 'No student found with that friend code.' })).toBeVisible();
  }
}

export class FriendRequestsPage extends BasePage {
  constructor(page: Page) {
    super(page, '/friends/requests', 'Friend Requests');
  }
}

/** A real friend's page, opened from the Friends list (see tests/fixtures/friends.ts). */
export class FriendPage extends BasePage {
  constructor(page: Page, private readonly friendName: string) {
    super(page, '/friends', friendName);
  }

  async goto() {
    await super.goto();
    await this.page.getByRole('link', { name: `View ${this.friendName}'s friend page` }).click();
  }

  async verifyAvailable() {
    await expect(this.page.getByRole('heading', { level: 1, name: this.friendName, exact: true })).toBeVisible();
    await expect(this.page).toHaveURL(/\/friends\/[^/]+--[0-9a-f-]{36}$/);
    await expect(this.page.getByRole('heading', { name: 'Weekly Schedule', exact: true })).toBeVisible();
    await expect(this.page.getByRole('heading', { name: 'Plan sharing', exact: true })).toBeVisible();
    await expect(this.page.getByRole('button', { name: 'Refresh shared info' })).toBeEnabled();
  }

  async compareAndShare() {
    await this.page.getByLabel('Semester to compare', { exact: true }).selectOption('Spring 2027');
    const view = this.page.getByRole('group', { name: 'Schedule display' });
    const own = view.getByRole('button', { name: 'Your schedule', exact: true });
    await own.click();
    await expect(own).toHaveAttribute('aria-pressed', 'true');
    const both = view.getByRole('button', { name: 'Both schedules', exact: true });
    await both.click();
    await expect(both).toHaveAttribute('aria-pressed', 'true');
    await this.page.getByLabel('Semester to share', { exact: true }).selectOption('Spring 2027');
    await this.page.getByRole('button', { name: 'Share plan', exact: true }).click();
    await this.page.getByRole('dialog').getByRole('button', { name: 'Share plan', exact: true }).click();
    await expect(this.page.getByText(`Your Spring 2027 plan is now shared with ${this.friendName.split(' ')[0]}.`, { exact: true })).toBeVisible();
    await this.page.getByRole('button', { name: 'Stop sharing', exact: true }).click();
    await this.page.getByRole('dialog').getByRole('button', { name: 'Stop sharing', exact: true }).click();
    await expect(this.page.getByText('Sharing stopped for Spring 2027.', { exact: true })).toBeVisible();
  }
}
