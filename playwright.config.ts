import { defineConfig, devices } from '@playwright/test';
import { loadEnv } from './scripts/env';

loadEnv();

/**
 * End-to-end acceptance tests (spec section 28). They run against a running instance with the demo data:
 *   npm run db:reset && npm run db:seed
 *   npm run dev & npm run realtime & npm run worker
 *   npm run test:e2e
 * Set E2E_BASE_URL to test another instance. Tests change demo data; re-seed afterwards.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL || process.env.APP_URL || 'http://localhost:3000',
    trace: 'off',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    // Use an already installed Chromium instead of the one bundled with this Playwright version, if given.
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } } : {}),
  },
});
