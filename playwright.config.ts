import { defineConfig, devices } from "@playwright/test";

// Browser smoke for auth pages (#135) — catches CSP / hydration /
// chunk-load regressions that curl and vitest can't see. Deliberately
// scoped to render + hydration checks; full form-submit flows need a
// live DB and belong in a follow-up.
//
// PORT picks the local port, 3000 when unset or empty. PLAYWRIGHT_BASE_URL,
// when set and non-empty, points the run at an existing server instead.
const rawPort = process.env.PORT || "3000";
const PORT = Number(rawPort);
if (!/^\d+$/.test(rawPort) || PORT < 1 || PORT > 65535) {
  throw new Error(
    `Invalid PORT "${rawPort}": expected a whole number from 1 to 65535.`,
  );
}
const LOCAL_URL = `http://localhost:${PORT}`;
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || LOCAL_URL;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
    // Vercel's preview toolbar injects scripts the CSP blocks; skip it.
    // The bypass secret lets the run through Deployment Protection.
    extraHTTPHeaders: {
      "x-vercel-skip-toolbar": "1",
      ...(process.env.VERCEL_AUTOMATION_BYPASS_SECRET
        ? {
            "x-vercel-protection-bypass":
              process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
          }
        : {}),
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  // Boot the built app on PORT (3000 by default) unless one is already
  // running (dev machine). CI's Smoke job uses this block; it is skipped
  // only when PLAYWRIGHT_BASE_URL points at a running server. The port is
  // passed to `next start` explicitly because it exits on an empty PORT.
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: `npm run start -- -p ${PORT}`,
        url: LOCAL_URL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
