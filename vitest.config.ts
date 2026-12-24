import { playwright } from '@vitest/browser-playwright'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Leaves room for whatever else is running on the machine.
    maxWorkers: 2,
    projects: [
      {
        test: {
          name: 'browser',
          include: ['tests/*.test.ts'],
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: false,
            provider: playwright({ launchOptions: { channel: 'chrome' } }),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
      { test: { name: 'server', include: ['tests/server/*.test.ts'], environment: 'node' } },
      { test: { name: 'e2e', include: ['tests/e2e/*.test.ts'], environment: 'node', testTimeout: 40_000 } },
    ],
  },
})
