import type { Page } from '@playwright/test';

export const plannedYear = Number(new Intl.DateTimeFormat('en-US', {
  timeZone: 'Pacific/Honolulu', year: 'numeric',
}).format(new Date())) + 1;

function section(courseNumber: string, title: string, crn: string) {
  return {
    subject: 'ICS', courseNumber, title, crn, section: '001', credits: 3,
    description: 'Fictional course response used for browser testing.',
    attributes: [], instructors: [{ firstName: 'Test', lastName: 'Instructor', email: null }],
    meetings: [{
      days: 'MWF', startTime: '9:00 AM', endTime: '9:50 AM',
      startDate: `01/15/${plannedYear}`, endDate: `05/15/${plannedYear}`,
      building: 'TEST', room: '100', meetingType: 'LEC',
    }],
    seatsAvailable: 10, enrollment: 10, maximumEnrollment: 20,
    waitlistAvailable: 5, waitlistCount: 0,
  };
}

export async function useCourseFixtures(page: Page) {
  await page.route(/\/api\/subjects(?:\?.*)?$/, (route) => route.fulfill({ json: ['ICS', 'MATH'] }));
  await page.route(/\/api\/courses(?:\?.*)?$/, async (route) => {
    const subject = new URL(route.request().url()).searchParams.get('subjectCode');
    await route.fulfill({ headers: { "X-Course-Data-Source": "live", "X-Course-Data-Completeness": "complete" }, json: !subject || subject === 'ICS' ? [
      section('3140', 'Software Engineering I', '12345'),
      section('3110', 'Algorithms', '12346'),
      section('111L0', 'Fictional Computing Lab', '12347'),
      section('310', 'Fictional Computing Course', '12348'),
    ] : subject === 'VIET' ? [{ ...section('1020', 'Elementary Vietnamese II', '12349'), subject: 'VIET' }] : [] });
  });
  await page.route('**/api/planner/terms', async (route) => {
    await route.fulfill({ json: { terms: [`${plannedYear}30`], complete: true } });
  });
}
