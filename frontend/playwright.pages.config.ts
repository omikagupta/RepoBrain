import { defineConfig, devices } from '@playwright/test'

const external = process.env.REPOBRAIN_PAGES_BASE
const baseURL = external ?? 'http://127.0.0.1:4190/RepoBrain/'
export default defineConfig({
  testDir: './e2e',
  testMatch: 'pages.spec.ts',
  use: { ...devices['Desktop Chrome'], baseURL, channel: process.env.REPOBRAIN_E2E_CHANNEL },
  webServer: external ? undefined : {
    command: 'npx vite preview --base /RepoBrain/ --host 127.0.0.1 --port 4190 --strictPort',
    url: baseURL,
  },
})
