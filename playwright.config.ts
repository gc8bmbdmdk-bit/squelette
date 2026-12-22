import { defineConfig } from '@playwright/test';

// Tests de bout en bout : deux navigateurs (MJ et joueur) sur la même table, serveur et site locaux.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    viewport: { width: 1440, height: 900 },
    launchOptions: { ...(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {}), args: ['--autoplay-policy=no-user-gesture-required'] },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
