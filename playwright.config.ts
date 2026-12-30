import { defineConfig, devices } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/preview.ts',
  forbidOnly: !!process.env.CI,
  workers: 2,
  reporter: 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    // WebKit can bypass Playwright request mocks on worker-controlled pages.
    { name: 'webkit', use: { ...devices['Desktop Safari'], serviceWorkers: 'block' } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
})
