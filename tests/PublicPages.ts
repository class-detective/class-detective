import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { BasePage } from './BasePage';

export class LandingPage extends BasePage {
  constructor(page: Page) {
    super(page, '/', "Discover courses. Plan ahead. Succeed together.");
  }

  async openAbout() {
    await this.page.getByRole('link', { name: 'Learn More', exact: true }).click();
  }
}

export class AboutPage extends BasePage {
  constructor(page: Page) {
    super(page, '/about', 'About Class Detective');
  }
}

export class CourseBrowserPage extends BasePage {
  constructor(page: Page) {
    super(page, '/courses', 'Browse Courses');
  }

  async verifyCourses() {
    await expect(this.page.getByRole('button', { name: /ICS 314/ })).toBeVisible();
    await expect(this.page.getByRole('button', { name: /ICS 311/ })).toBeVisible();
  }

  async searchAndOpenCourse() {
    await this.page.getByRole('searchbox', { name: 'Search by course code or name' }).fill('ICS 314');
    await expect(this.page.getByRole('button', { name: /ICS 311/ })).toHaveCount(0);
    await this.page.getByRole('button', { name: /ICS 314/ }).click();
    await this.page.getByRole('link', { name: /View course details/ }).click();
  }
}

export class CourseDetailsPage extends BasePage {
  constructor(page: Page) {
    super(page, '/courses/ICS-314', /ICS 314.*Software Engineering I/);
  }

  async verifyAvailable() {
    await super.verifyAvailable();
    await expect(this.page.getByRole('heading', { name: 'Prerequisites', exact: true })).toBeVisible();
    await expect(this.page.getByRole('heading', { name: 'Sections', exact: true })).toBeVisible();
    await expect(this.page.getByRole('cell', { name: '12345', exact: true })).toBeVisible();
  }
}
