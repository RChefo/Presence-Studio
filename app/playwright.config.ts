import { defineConfig } from "@playwright/test";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "..");
export const data = join(root, "target/e2e/data");
export const address = "http://localhost:5299/";
export const discordBase = process.platform === "win32" ? "\\\\.\\pipe\\ps-e2e" : "/tmp/ps-e2e";

const webkit = process.env.PS_BROWSER === "webkit";

/**
 * End-to-end tests: the interface in Edge (the same engine as WebView2), the real background
 * engine, and a stand-in for Discord. Build first: `cargo build -p presence-engine` and
 * `cargo build -p presence-discord --example mock`.
 */
export default defineConfig({
  testDir: "e2e",
  outputDir: "../target/e2e/results",
  timeout: 60_000,
  expect: { timeout: 5_000 },
  // The computers of GitHub are small: with more at once, a single step can take longer than its limit.
  workers: process.env.CI ? 1 : 4,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: "line",
  // One server for all workers. Each worker asks it for an engine of its own.
  webServer: {
    command: "node node_modules/vite/bin/vite.js --port 5299 --bypass-lock",
    url: address,
    reuseExistingServer: false,
    // Any number will do for the stand-in. A release has the one of Presence Studio in it.
    env: { PRESENCE_STUDIO_APP_ID: "123456789012345678", PS_DATA: data, PRESENCE_STUDIO_DISCORD: discordBase, PS_VITE_CACHE: join(root, "target/e2e/vite") },
  },
  // PS_BROWSER=webkit runs them in the engine that macOS and Linux use for the window.
  use: { ...(webkit ? { browserName: "webkit" } : { channel: process.platform === "win32" ? "msedge" : undefined }), viewport: { width: 1080, height: 720 }, trace: "retain-on-failure" },
});
