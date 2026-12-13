import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 240000,
  use: {
    baseURL: 'http://localhost:4173',
    browserName: 'firefox',
    launchOptions: {
            browserName: 'firefox',
    },
  },
  webServer: {
    command: 'npm run preview -- --port 4173',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
  },
});
