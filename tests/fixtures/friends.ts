import type { APIRequestContext, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { Student } from './student';

type SemesterTerm = 'Spring' | 'Fall';

/** A one-course semester plan in the format the planner API saves. */
export function makePlan(term: SemesterTerm, year: number, code: string, crn: string) {
  return {
    term,
    year,
    courses: [{
      status: 'scheduled',
      termCode: term === 'Fall' ? `${year + 1}10` : `${year}30`,
      crn,
      section: '001',
      code,
      name: `${code} example course`,
      credits: 3,
      instructors: [],
      meetings: [{
        days: 'M W F', startTime: '9:00 AM', endTime: '9:50 AM',
        startDate: `${year}-01-10`, endDate: `${year}-05-10`,
        building: 'Test Hall', room: '101', meetingType: 'Lecture',
      }],
    }],
  };
}

/**
 * Creates a real second account that is friends with the signed-in student.
 * Both students save a Spring 2027 plan, and the friend shares theirs.
 * Replaces the M2 sample friends, which only existed in development mode.
 */
export async function addSharingFriend(page: Page, friendSession: APIRequestContext, friend: Student) {
  const session = await page.request.get('/api/auth/session');
  expect(session.ok(), 'The signed-in student should have a session').toBeTruthy();
  const { user: me } = await session.json();

  const registered = await friendSession.post('/api/auth/register', { data: friend });
  expect(registered.status(), 'Friend registration should succeed').toBe(201);
  const { account } = await registered.json();

  expect((await page.request.post('/api/friends', { data: { action: 'send', userId: account.id } })).status()).toBe(200);
  expect((await friendSession.post('/api/friends', { data: { action: 'accept', userId: me.id } })).status()).toBe(200);

  expect((await page.request.put('/api/planner', { data: { semesters: [makePlan('Spring', 2027, 'ICS 311', 'viewer-crn')] } })).status()).toBe(200);
  expect((await friendSession.put('/api/planner', { data: { semesters: [makePlan('Spring', 2027, 'ICS 321', 'friend-crn')] } })).status()).toBe(200);
  expect((await friendSession.post(`/api/friends/${me.id}/plans`, { data: { semester: 'Spring 2027', share: true } })).status()).toBe(200);
  return account as { id: string };
}
