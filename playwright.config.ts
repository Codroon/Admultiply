import { defineConfig, devices } from "@playwright/test";
import { TEST_ENV } from "./e2e/env.mjs";

/* The dashboard in every browser a customer may open it with.

     npm run e2e:build && npm run e2e

   Chrome's engine is also Edge, Brave, Opera, Vivaldi and Samsung Internet.
   Every browser on an iPhone or an iPad is Safari's engine, whatever its
   name. So these are the three that exist, at the two sizes that matter,
   and the one hard case: Firefox on a Linux laptop with no video decoders. */

/* E2E_HOST=cloudflare runs the same tests on Cloudflare's own engine instead
   of Node.js. It needs a clean copy of the code: see cloudflare/build.mjs. */
const onCloudflare = process.env.E2E_HOST === "cloudflare";

const laptop = { viewport: { width: 1440, height: 900 } };

export default defineConfig({
  testDir: "e2e",
  timeout: 45_000,
  expect: { timeout: 12_000 },
  fullyParallel: true,
  // Videos and timers. More at once and the machine is what is being tested.
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: "http://localhost:3100",
    screenshot: "only-on-failure",
    trace: "on-first-retry",
  },
  projects: [
    { name: "chrome", use: { ...devices["Desktop Chrome"], ...laptop, channel: "chrome" } },
    { name: "edge", use: { ...devices["Desktop Edge"], ...laptop, channel: "msedge" } },
    { name: "android", use: { ...devices["Pixel 7"], channel: "chrome", colorScheme: "dark" } },
    { name: "firefox", use: { ...devices["Desktop Firefox"], ...laptop } },
    {
      name: "firefox-no-decoders",
      use: {
        ...devices["Desktop Firefox"],
        ...laptop,
        colorScheme: "dark",
        launchOptions: {
          firefoxUserPrefs: {
            "media.ffmpeg.enabled": false,
            "media.gmp-gmpopenh264.enabled": false,
            "media.wmf.enabled": false,
            "media.rdd-wmf.enabled": false,
            "media.utility-wmf.enabled": false,
          },
        },
      },
    },
    { name: "safari", use: { ...devices["Desktop Safari"], ...laptop } },
    { name: "iphone", use: { ...devices["iPhone 15"], colorScheme: "dark" } },
  ],
  webServer: [
    { command: "node e2e/pipeline.mjs", url: "http://localhost:8901/health" },
    {
      command: onCloudflare ? "npm run cf:start" : "npx next start -p 3100",
      url: "http://localhost:3100/login",
      env: TEST_ENV,
      timeout: 90_000,
    },
  ],
});
