import { defineConfig } from "@playwright/test"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"

const port = 4328
const baseURL = "http://127.0.0.1:" + port
export default defineConfig({
  testDir: ".",
  workers: 1,
  retries: 0,
  timeout: 40000,
  use: {
    baseURL,
    channel:
      process.env.QUIETOWL_BROWSER ||
      (existsSync("/Applications/Google Chrome.app") ? "chrome" : undefined),
    screenshot: "only-on-failure",
    locale: "zh-CN",
  },
  webServer: {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    command: "node tests/browser/server.ts",
    url: baseURL,
    env: { QUIETOWL_PORT: String(port) },
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    reuseExistingServer: false,
  },
})
