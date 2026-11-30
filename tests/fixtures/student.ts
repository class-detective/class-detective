import { randomUUID } from 'node:crypto';
import { expect, test as base } from '@playwright/test';

export type Student = {
  fullName: string;
  major: string;
  email: string;
  password: string;
};

export const test = base.extend<{ student: Student; signedIn: Student }>({
  student: async ({ browserName }, provide) => {
    await provide({
      fullName: 'Playwright Test Student',
      major: 'Computer Science',
      email: `playwright-${browserName}-${randomUUID()}@example.test`,
      password: `Test-${randomUUID()}!`,
    });
  },
  signedIn: async ({ page, student }, provide) => {
    const response = await page.request.post('/api/auth/register', { data: student });
    expect(response.ok(), `Test account registration returned ${response.status()}`).toBeTruthy();
    const session = await page.request.get('/api/auth/session');
    expect(session.ok()).toBeTruthy();
    expect(await session.json()).toMatchObject({ user: { email: student.email } });
    try {
      await provide(student);
    } finally {
      await page.request.delete('/api/auth/session');
    }
  },
});

export { expect } from '@playwright/test';
