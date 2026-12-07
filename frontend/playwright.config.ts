import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  timeout: 60000,
  expect: { timeout: 20000 },
  use: {
    baseURL: "http://127.0.0.1:3210",
    channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
  },
  workers: 1,
  reporter: "list",
});
