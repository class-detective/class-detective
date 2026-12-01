import { expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { BasePage } from './BasePage';

export class UploadPage extends BasePage {
  constructor(page: Page) {
    super(page, '/upload', 'Upload Your Transcript');
  }

  async verifyAvailable() {
    await super.verifyAvailable();
    await expect(this.page.getByRole('button', { name: 'Browse files', exact: true })).toBeEnabled();
  }

  async uploadTranscript() {
    const fileInput = this.page.locator('input[type=file]');
    await expect(fileInput).toHaveAttribute('data-hydrated', 'true');
    await fileInput.setInputFiles(resolve('tests/fixtures/transcript.csv'));
    await expect(this.page.getByText('CSV converted', { exact: true })).toBeVisible();
    await expect(this.page.getByRole('row').filter({ hasText: 'ICS 111' })).toContainText('Completed');
    await expect(this.page.getByRole('row').filter({ hasText: 'ICS 111' })).toContainText('Introduction to Computer Science');
  }

  async removeTranscript() {
    await this.page.getByRole('button', { name: 'Remove file', exact: true }).click();
    await this.page.getByRole('dialog').getByRole('button', { name: 'Remove file', exact: true }).click();
    await expect(this.page.getByText('CSV converted', { exact: true })).toHaveCount(0);
  }
}
