import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  globalSetup: "./e2e/setup.js",
  workers: 2,
  use: {
    baseURL: "http://127.0.0.1:5187",
    channel: process.platform === "win32" ? "msedge" : undefined,
  },
});
