import { defineConfig } from '@playwright/test';

const port = 4399;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  workers: 1, // les tests partagent le même serveur et la même base
  use: {
    locale: 'fr-FR',
    baseURL: `http://127.0.0.1:${port}`,
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
      : {},
  },
  webServer: {
    command: `node dist/server/server/index.js`,
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    env: {
      AGENTTRAIL_PORT: String(port),
      AGENTTRAIL_DB: 'tests/.e2e.sqlite',
      AGENTTRAIL_RESET_DB: '1',
    },
  },
});
