import { defineConfig, devices } from '@playwright/test';

const isCi = Boolean(process.env['CI']);

/**
 * End-to-end tests run the real Angular dev server against a local mock of the API
 * (e2e/mock-server.mjs, built from API-CONTRACT.md and contract-fixtures/). No key, no network.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:4200',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 5'] } },
  ],
  webServer: [
    {
      command: 'node e2e/mock-server.mjs',
      url: 'http://localhost:3000/api/health',
      reuseExistingServer: !isCi,
    },
    {
      command: 'npx ng serve --port 4200',
      url: 'http://localhost:4200',
      reuseExistingServer: !isCi,
      timeout: 180_000,
    },
  ],
});
