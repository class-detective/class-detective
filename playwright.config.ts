import { defineConfig, devices } from '@playwright/test';
import { config as loadEnv } from 'dotenv';
import { getTestDatabaseUrls } from './tests/fixtures/database';

loadEnv({ path: ['.env.local', '.env'] });

const { direct: playwrightDatabaseUrl, pooled: playwrightDatabaseUrlPooled } = getTestDatabaseUrls();

const baseURL = 'http://127.0.0.1:3100';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run dev -- --hostname 127.0.0.1 --port 3100',
    url: baseURL,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      DATABASE_URL: playwrightDatabaseUrl,
      DATABASE_URL_POOLED: playwrightDatabaseUrlPooled,
      // Server-side course data for shared eligibility (browser mocks can't reach server requests).
      COURSE_CATALOG_FIXTURE: 'tests/fixtures/course-catalog.json',
      COURSE_DATA_OFFLINE_TERM: '209930',
    },
  },
});
