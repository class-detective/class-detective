import { expect, test, type Page } from '@playwright/test';

// Fictional course data. Fall 2026 at Manoa lists two ICS courses so the
// search and level filter have something to narrow down.
function section(courseNumber: string, title: string, crn: string) {
  return {
    subject: 'ICS', courseNumber, title,
    description: 'Fictional course response.', crn, section: '001', credits: 3,
    attributes: [], instructors: [], meetings: [], seatsAvailable: 10,
    enrollment: 10, maximumEnrollment: 20, waitlistCount: 0,
  };
}

async function mockCourses(page: Page) {
  await page.route(/\/api\/subjects(?:\?.*)?$/, (route) => route.fulfill({ json: ['ICS', 'MATH'] }));
  await page.route(/\/api\/courses(?:\?.*)?$/, async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const fall = params.get('termCode') === '202710' && params.get('subjectCode') === 'ICS';
    await route.fulfill({ json: fall
      ? [section('2110', 'Intro to Computer Science II', '11111'), section('3140', 'Software Engineering I', '22222')]
      : [] });
  });
}

async function browseToSoftwareEngineering(page: Page) {
  await page.goto('/courses');
  await page.getByLabel('Select semester').selectOption('202710');
  await page.getByLabel('Search by course code or name').fill('software');
  await page.getByRole('button', { name: /Filters/ }).click();
  await page.getByLabel('Course level').selectOption('300');
  await page.getByRole('button', { name: /ICS 314.*Software Engineering I/ }).click();
  await expect(page).toHaveURL(/\/courses\?termCode=202710&q=software&level=300&open=ICS-314$/);
}

async function expectRestored(page: Page) {
  await expect(page.getByLabel('Select semester')).toHaveValue('202710');
  await expect(page.getByLabel('Search by course code or name')).toHaveValue('software');
  await expect(page.getByLabel('Course level')).toHaveValue('300');
  await expect(page.getByRole('button', { name: /ICS 314.*Software Engineering I/ })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('button', { name: /ICS 211/ })).toHaveCount(0);
  await expect(page).toHaveURL(/\/courses\?termCode=202710&q=software&level=300&open=ICS-314$/);
}

test('Back to search returns to the same semester, search, filters and open course', async ({ page }) => {
  await mockCourses(page);
  await browseToSoftwareEngineering(page);
  await page.getByRole('link', { name: /View course details/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: /ICS 314.*Software Engineering I/ })).toBeVisible();
  await page.getByRole('link', { name: /Back to search/ }).click();
  await expectRestored(page);
});

test('the browser back button, navbar link and a reload keep the search', async ({ page }) => {
  await mockCourses(page);
  await browseToSoftwareEngineering(page);
  await page.getByRole('link', { name: /View course details/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: /ICS 314/ })).toBeVisible();
  await page.goBack();
  await expectRestored(page);

  await page.goto('/about');
  await page.getByRole('navigation').getByRole('link', { name: 'Courses', exact: true }).click();
  await expectRestored(page);

  await page.reload();
  await expectRestored(page);
});

test('clearing filters and changing semester are saved too', async ({ page }) => {
  await mockCourses(page);
  await browseToSoftwareEngineering(page);
  await page.getByRole('button', { name: /Clear filters/ }).click();
  await page.getByLabel('Search by course code or name').fill('');
  await page.getByLabel('Select semester').selectOption('202730');
  await expect(page).toHaveURL(/\/courses$/);
  await page.goto('/about');
  await page.goto('/courses');
  await expect(page.getByLabel('Select semester')).toHaveValue('202730');
  await expect(page.getByLabel('Search by course code or name')).toHaveValue('');
});

test('Back to search from a course opened in a new tab starts on that course\'s semester and campus', async ({ page }) => {
  await mockCourses(page);
  await page.goto('/courses/ICS-314?termCode=202710&campusCode=HIL&semester=Fall+2026');
  await page.getByRole('link', { name: /Back to search/ }).click();
  await expect(page.getByLabel('Select semester')).toHaveValue('202710');
  await expect(page.getByLabel('Select campus')).toHaveValue('HIL');
  await expect(page).toHaveURL(/\/courses\?termCode=202710&campusCode=HIL$/);
});

test('a shared link opens with its settings and ignores invalid values', async ({ page }) => {
  await mockCourses(page);
  await page.goto('/courses?termCode=202710&q=intro&level=999&campusCode=NOPE');
  await expect(page.getByLabel('Select semester')).toHaveValue('202710');
  await expect(page.getByLabel('Select campus')).toHaveValue('MAN');
  await expect(page.getByLabel('Search by course code or name')).toHaveValue('intro');
  await expect(page.getByRole('button', { name: /ICS 211.*Intro to Computer Science II/ })).toBeVisible();
  await expect(page).toHaveURL(/\/courses\?termCode=202710&q=intro$/);
});

// The instructor picker should anchor to its own trigger, not the tallest
// filter in the same CSS grid row (e.g. the wrapped meeting-day buttons).
for (const width of [1280, 1024, 320]) {
  test(`instructor dropdown stays beside its trigger at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockCourses(page);
    await page.route(/\/api\/courses(?:\?.*)?$/, (route) => route.fulfill({ json: [
      { ...section('2110', 'Intro to Computer Science II', '11111'), instructors: [{ firstName: 'Test', lastName: 'Instructor' }] },
      { ...section('3140', 'Software Engineering I', '22222'), instructors: [{ firstName: 'Other', lastName: 'Teacher' }] },
    ] }));
    await page.goto('/courses?termCode=202710');
    await expect(page.getByRole('button', { name: /ICS 211.*Intro to Computer Science II/ })).toBeVisible();
    await page.getByRole('button', { name: /Filters/ }).click();
    const trigger = page.getByRole('button', { name: 'Instructor', exact: true });
    await trigger.click();
    const search = page.getByRole('searchbox', { name: 'Search instructors' });
    await expect(search).toBeVisible();
    const triggerBox = await trigger.boundingBox();
    const searchBox = await search.boundingBox();
    expect(triggerBox).not.toBeNull();
    expect(searchBox).not.toBeNull();
    const gap = searchBox!.y - (triggerBox!.y + triggerBox!.height);
    expect(gap, 'search box should start just below the instructor button').toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(24);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await search.fill('test instructor');
    await page.getByRole('option', { name: 'Test Instructor', exact: true }).click();
    await expect(trigger).toContainText('Test Instructor');
    await expect(search).toHaveCount(0);
    await expect(page.getByRole('button', { name: /ICS 314.*Software Engineering I/ })).toHaveCount(0);
  });
}


test('Course Browse can look up a department missing from the returned index', async ({ page }) => {
  await mockCourses(page);
  await page.route(/\/api\/courses(?:\?.*)?$/, route => {
    const subject = new URL(route.request().url()).searchParams.get('subjectCode');
    return route.fulfill({ json: subject === 'VIET' ? [{ ...section('1020', 'Elementary Vietnamese II', '33333'), subject: 'VIET' }] : [] });
  });
  await page.goto('/courses');
  await page.getByRole('button', { name: 'Department: ICS', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search subject codes' }).fill('VIET');
  await page.getByRole('option', { name: 'Search for VIET', exact: true }).click();
  await expect(page.getByRole('button', { name: /VIET 102.*Elementary Vietnamese II/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Department: VIET', exact: true })).toBeVisible();
});
