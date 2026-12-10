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

  async uploadPdfTranscript() {
    const fileInput = this.page.locator('input[type=file]');
    await expect(fileInput).toHaveAttribute('data-hydrated', 'true');
    await fileInput.setInputFiles(resolve('tests/fixtures/sample-transcript-2.pdf'));
    await expect(this.page.getByText('PDF converted', { exact: true })).toBeVisible();
    await expect(this.page.getByText('Jane Sample', { exact: true })).toBeVisible();
    await expect(this.page.getByRole('row').filter({ hasText: 'ICS 491' })).toContainText('Special Topics: Human-Computer Interaction and Accessible Design');
    await expect(this.page.getByRole('row').filter({ hasText: 'ICS 435' })).toContainText('In progress');
  }

  private get savedPanel() {
    return this.page.getByRole('region', { name: 'Saved transcript' });
  }

  async saveToProfile(buttonName = 'Save to my profile') {
    await this.page.getByRole('button', { name: buttonName, exact: true }).click();
    await expect(this.page.getByText('Saved to your profile.', { exact: true })).toBeVisible();
    const results = this.page.getByRole('region', { name: 'Review your courses' });
    await expect(results.getByRole('link', { name: 'View Academic History', exact: true })).toHaveAttribute('href', '/academic-history');
    await expect(results.getByRole('link', { name: 'Browse Courses', exact: true })).toHaveAttribute('href', '/courses');
    await expect(results.getByRole('button', { name: /save to my profile|replace saved transcript/i })).toHaveCount(0);
  }

  async verifySavedTranscript(fileName: string, type: 'PDF' | 'CSV') {
    await expect(this.savedPanel.getByText(fileName, { exact: true })).toBeVisible();
    await expect(this.savedPanel).toContainText(`${type} ·`);
  }

  async verifyNoSavedTranscript() {
    await expect(this.savedPanel).toContainText('No transcript saved yet.');
  }

  async removeSavedTranscript() {
    await this.savedPanel.getByRole('button', { name: 'Remove from profile', exact: true }).click();
    await this.page.getByRole('dialog').getByRole('button', { name: 'Remove from profile', exact: true }).click();
    await this.verifyNoSavedTranscript();
  }

  async removeTranscript() {
    await this.page.getByRole('button', { name: 'Remove file', exact: true }).click();
    await this.page.getByRole('dialog').getByRole('button', { name: 'Remove file', exact: true }).click();
    await expect(this.page.getByText('CSV converted', { exact: true })).toHaveCount(0);
  }
}
