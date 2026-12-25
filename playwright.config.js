import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const PORT = 3210;

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { channel: 'chromium' },
    },
  ],
  webServer: {
    command: 'node dev/server.js',
    url: `http://localhost:${PORT}/article`,
    env: { PORT: String(PORT), DATA_DIR: join(tmpdir(), 'newsletter-tests') },
    reuseExistingServer: !process.env.CI,
  },
});
