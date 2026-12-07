import { expect, type Page } from '@playwright/test';
import { plannedYear } from '../fixtures/courses';
import { BasePage } from './BasePage';

export class PlannerPage extends BasePage {
  constructor(page: Page) {
    super(page, '/planner', 'Course Planner');
  }

  async verifyAvailable() {
    await super.verifyAvailable();
    await expect(this.page.getByRole('heading', { name: 'Add a Semester', exact: true })).toBeVisible();
    await expect(this.page.getByRole('heading', { name: 'Your Plan', exact: true })).toBeVisible();
  }

  async addSemester() {
    await this.page.locator('form').getByRole('combobox').selectOption('Spring');
    await this.page.getByPlaceholder('YYYY').fill(String(plannedYear));
    await this.page.getByRole('button', { name: '+ Add Semester', exact: true }).click();
    await expect(this.page.getByRole('heading', { name: `Spring ${plannedYear}`, exact: true })).toBeVisible();
  }

  async addAndRemoveCourse() {
    const semester = this.page.getByRole('region', { name: `Spring ${plannedYear}`, exact: true });
    await semester.getByPlaceholder('Search courses...').fill('ICS 314');
    await semester.getByRole('button', { name: 'Add ICS 314, CRN 12345', exact: true }).click();
    const planned = semester.getByRole('button', { name: 'Show planned information for ICS 314', exact: true });
    await expect(planned).toBeVisible();
    await expect(this.page.getByText('All changes saved', { exact: true })).toBeVisible();
    await this.page.reload();
    await expect(planned).toBeVisible();
    await planned.click();
    await semester.getByRole('button', { name: `Remove ICS 314 from Spring ${plannedYear}`, exact: true }).click();
    await this.page.getByRole('dialog').getByRole('button', { name: 'Remove Course', exact: true }).click();
    await expect(semester.getByText('No courses planned for this semester yet.', { exact: true })).toBeVisible();
    await expect(this.page.getByText('All changes saved', { exact: true })).toBeVisible();
  }
}
