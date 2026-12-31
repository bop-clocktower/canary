// The critical journeys of the site, in a real browser. `canary verify` picks
// which of e2e/*.spec.mjs to run: see .canary/coverage.json.
//
// They open the built site here, or the public one when SITE_URL is set.
import { defineConfig, devices } from '@playwright/test';

const PORT = 4329;
const deployed = process.env.SITE_URL;

export default defineConfig({
  testDir: './e2e',
  forbidOnly: Boolean(process.env.CI),
  // A journey that only passes on a second try is worth a look.
  retries: 0,
  reporter: [
    ['list'],
    ['json', { outputFile: 'playwright-report/journeys.json' }],
  ],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: deployed || `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  webServer: deployed
    ? undefined
    : {
        // Without --ignore-lock, Astro moves the server to the background when
        // an agent starts it, and Playwright can't stop it.
        command: `npm run preview -- --port ${PORT} --ignore-lock`,
        port: PORT,
        reuseExistingServer: false,
      },
});
