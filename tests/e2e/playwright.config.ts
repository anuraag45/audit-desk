import { defineConfig, devices } from "@playwright/test";

// Browser suite. Not part of `npm test` (vitest only picks up tests/**/*.test.ts).
//
// Each browser gets its own production server and its own in-memory MongoDB with FIXTURE data
// (scripts/e2e-server.ts), because the tests change data (archive, delete, revoke). Run `npm run build` first.
// E2E_BROWSERS limits the run, e.g. E2E_BROWSERS=chromium npm run test:e2e.
const ALL = {
  chromium: { device: devices["Desktop Chrome"], port: 3111, mongo: 27555 },
  firefox: { device: devices["Desktop Firefox"], port: 3112, mongo: 27556 },
  webkit: { device: devices["Desktop Safari"], port: 3113, mongo: 27557 },
} as const;
type Name = keyof typeof ALL;

const wanted = (process.env.E2E_BROWSERS ?? "chromium,firefox,webkit").split(",").map((s) => s.trim()) as Name[];
const browsers = wanted.filter((n) => n in ALL);
if (browsers.length === 0) throw new Error(`E2E_BROWSERS must list chromium, firefox or webkit (got "${process.env.E2E_BROWSERS}")`);

const origin = (name: Name) => `${name === "webkit" ? "https" : "http"}://127.0.0.1:${ALL[name].port}`;

export default defineConfig({
  testDir: ".",
  outputDir: "../../test-results",
  // Tests in a file share one fixture database and run in order.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { outputFolder: "../../playwright-report", open: "never" }]],
  use: { trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: browsers.map((n) => ({
    command: `npx tsx scripts/e2e-server.ts ${ALL[n].port} ${ALL[n].mongo}${n === "webkit" ? " --https" : ""}`,
    cwd: "../..",
    url: `${origin(n)}/login`,
    ignoreHTTPSErrors: n === "webkit",
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: "ignore",
    stderr: "pipe",
  })),
  projects: browsers.flatMap((n) => {
    const base = { ...ALL[n].device, baseURL: origin(n), ignoreHTTPSErrors: n === "webkit" };
    return [
      { name: `${n}-setup`, testMatch: /auth\.setup\.ts/, use: base },
      { name: n, testMatch: /\.spec\.ts/, dependencies: [`${n}-setup`], use: { ...base, storageState: `.e2e/state-${n}.json` } },
    ];
  }),
});
