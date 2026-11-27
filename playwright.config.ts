import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: {
    timeout: 12_000,
  },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3000',
    channel: 'chrome',
    viewport: { width: 1280, height: 800 },
    geolocation: { latitude: -6.8906, longitude: 107.6105 },
    permissions: ['geolocation'],
    trace: 'retain-on-failure',
  },
});
