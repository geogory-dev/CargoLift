import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:4200',
    // Headless Chromium does not expose WebGL unless SwiftShader is enabled.
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
});
