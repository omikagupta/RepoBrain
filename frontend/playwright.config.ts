import { defineConfig, devices } from '@playwright/test'

const real = Boolean(process.env.REPOBRAIN_E2E_BASE)
const mockBase = process.env.REPOBRAIN_E2E_MOCK_BASE
export default defineConfig({
  testDir: './e2e',
  testMatch: real ? '**/real.spec.ts' : '**/mocked.spec.ts',
  timeout: 30_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.REPOBRAIN_E2E_BASE || mockBase || 'http://127.0.0.1:4173',
    channel: process.env.REPOBRAIN_E2E_CHANNEL,
    trace: 'retain-on-failure',
  },
  webServer: real || mockBase ? undefined : { command: 'npm run dev -- --port 4173 --strictPort', url: 'http://127.0.0.1:4173' },
})
