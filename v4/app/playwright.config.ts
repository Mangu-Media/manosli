import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end configuration.
 *
 * - Default: builds `dist/` is served by `vite preview` on 127.0.0.1:4173
 *   (Playwright's `webServer` starts and stops it). Run `npm run build` first.
 * - `E2E_BASE_URL=https://example.com npx playwright test` runs the same
 *   spec against a deployed site and does NOT start a local server. The spec
 *   is read-only: it never creates an account and only touches localStorage
 *   in the test browser.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:4173';
const isRemote = Boolean(process.env.E2E_BASE_URL);

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Audio playback must not be gated on a user gesture in headless mode.
        launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
      },
    },
  ],
  webServer: isRemote
    ? undefined
    : {
        command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
        stdout: 'ignore',
        stderr: 'pipe',
      },
});
