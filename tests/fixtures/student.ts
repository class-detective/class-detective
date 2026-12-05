import { randomUUID } from 'node:crypto';
import { expect, test as base } from '@playwright/test';
import { deleteTestAccounts, withTestDatabase } from './database';

export type Student = {
  fullName: string;
  major: string;
  email: string;
  password: string;
};

type CreateStudent = (fullName?: string) => Student;

export const test = base.extend<{ createStudent: CreateStudent; student: Student; signedIn: Student }>({
  createStudent: [async ({ browserName, baseURL }, provide) => {
    const emails: string[] = [];
    const createStudent: CreateStudent = (fullName = 'Playwright Test Student') => {
      const email = `playwright-${browserName}-${randomUUID()}@example.test`;
      emails.push(email);
      return {
        fullName,
        major: 'Computer Science',
        email,
        password: `Test-${randomUUID()}!`,
      };
    };
    try {
      await provide(createStudent);
    } finally {
      if (emails.length) {
        await withTestDatabase(baseURL, (client) => deleteTestAccounts(client, emails));
      }
    }
  }, { timeout: 45_000 }],
  student: async ({ createStudent }, provide) => {
    await provide(createStudent());
  },
  signedIn: async ({ page, student }, provide) => {
    const response = await page.request.post('/api/auth/register', { data: student, timeout: 30_000 });
    expect(response.status(), 'Test account registration should succeed').toBe(201);
    const session = await page.request.get('/api/auth/session', { timeout: 15_000 });
    expect(session.ok()).toBeTruthy();
    expect(await session.json()).toMatchObject({ user: { email: student.email } });
    await provide(student);
  },
});

export { expect } from '@playwright/test';
