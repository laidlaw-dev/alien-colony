import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // Uses the system Chrome, so no Playwright browser download is needed.
  use: { channel: 'chrome', baseURL: 'http://localhost:4179', viewport: { width: 1280, height: 800 } },
  webServer: {
    command: 'npx vite build && npx vite preview --port 4179 --strictPort',
    url: 'http://localhost:4179',
    reuseExistingServer: false,
  },
});
