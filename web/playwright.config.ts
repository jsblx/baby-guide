import { defineConfig, devices } from '@playwright/test'

// Each test starts the built app itself (tests/e2e/running-app.ts), with a data folder of its own.
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { trace: 'retain-on-failure' },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'] } }],
})
