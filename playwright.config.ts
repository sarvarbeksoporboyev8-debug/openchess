import { defineConfig } from "@playwright/test";

// E2E against the deployed site by default; override with E2E_BASE for a local stack.
export default defineConfig({
  testDir: "./e2e",
  timeout: 45000,
  expect: { timeout: 10000 },
  use: { baseURL: process.env.E2E_BASE || "https://openchess.pages.dev", headless: true },
  reporter: "line",
});
