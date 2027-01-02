import { globSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const ROOT = import.meta.dirname;

// Everything a run writes goes into a folder named after its process: two runs in one checkout would otherwise
// clear each other's. The workers read this file too, and inherit the name.
const run = (process.env.E2E_RUN ??= String(process.pid));
// What `--last-failed` goes by. By default it would sit among the results and stay there after a green run.
process.env.PLAYWRIGHT_LAST_RUN_OUTPUT_FILE ??= join(ROOT, 'node_modules/.cache/playwright-last-run.json');

// Structure and colours, which are what these look at, are the same in every browser. Only in high contrast each has colours of
// its own, and Safari has no such mode. The narrow page of a phone is not the wide one.
const SAME_IN_SAFARI = /@accessibility/;

// From the root on, because another checkout may sit in a folder inside this one, with the same tests in it. On Windows
// folders are parted by a backslash.
const SPECS = new RegExp(`^${[ROOT.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), '(apps|packages|tools)', '[^\\\\/]+', 'e2e', '.*\\.spec\\.ts'].join('[\\\\/]')}$`);
const EVERY_TOOL = /[\\/]every-tool\.spec\.ts$/;
const ON_IPHONE = /[\\/]iphone\.spec\.ts$/;

export default defineConfig({
  testMatch: SPECS,
  outputDir: join('test-results', run),
  preserveOutput: 'failures-only',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // A test that passes only sometimes has found a mistake, or is one. A second try would hide it.
  retries: 0,
  // Few, and patient: other checkouts run theirs on the same computer at the same time.
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: process.env.E2E_ORIGIN,
    locale: 'en-US',
    timezoneId: 'Europe/Sofia',
    actionTimeout: 15_000,
    // The tests that are about it use `testWithWorker`, which says why the others do not.
    serviceWorkers: 'block',
    // It has the page as it was at every step. A film of it on top would cost more than most tests do.
    trace: { mode: 'retain-on-failure', screenshots: false },
    screenshot: 'only-on-failure',
  },
  projects: [
    // On Linux, one without a window pushes the letters about more than any desktop does, and lines get other widths by that.
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...(process.env.DEVICE ? devices[process.env.DEVICE] : {}), ...JSON.parse(process.env.CONDITIONS || '{}'),  launchOptions: { args: ['--font-render-hinting=slight'], ...(process.env.OLD_CHROME ? { executablePath: process.env.OLD_CHROME } : {}) } } },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'], ...(process.env.DEVICE ? devices[process.env.DEVICE] : {}), ...JSON.parse(process.env.CONDITIONS || '{}'), 
        // Playwright turns colour management off. With what the real Firefox has, a photo in Display P3 keeps its colours.
        launchOptions: { firefoxUserPrefs: { 'gfx.color_management.mode': 2, 'gfx.color_management.rendering_intent': 0 } },
      },
    },
    { name: 'webkit', grepInvert: SAME_IN_SAFARI, use: devices['Desktop Safari'] },
    { name: 'phone', use: { ...devices['iPhone 14'], viewport: { width: 390, height: 844 } } },
    // The oldest one that the site is made for. It is there only in a container, which GitHub starts ("Which browsers" in README).
    ...(process.env.E2E_OLDEST === 'chrome' ? [{
      name: 'chrome109',
      use: {
        launchOptions: { executablePath: globSync('/ms-playwright/chromium-*/chrome-linux/chrome')[0], args: ['--font-render-hinting=slight'] },
        ...devices['Desktop Chrome'],
      },
    }] : []),
    // The other two of that age speak only with the Playwright of their time, and these tests know how (`oldest.ts` in packages/e2e).
    ...(process.env.E2E_OLDEST === 'firefox' ? [{ name: 'firefox115', testMatch: EVERY_TOOL }] : []),
    ...(process.env.E2E_OLDEST === 'safari' ? [{ name: 'safari16', testMatch: EVERY_TOOL }] : []),
    // The Safari of an iPhone, which Xcode plays on a Mac (`tryIphones.ts` in packages/e2e). Everything there takes its time.
    ...(process.env.E2E_IPHONE ? [{ name: 'iphone', testMatch: [EVERY_TOOL, ON_IPHONE], timeout: 300_000, expect: { timeout: 60_000 } }] : []),
    // The one that comes with Windows. Nothing is installed for it, and other computers have none.
    ...(process.platform === 'win32' ? [{ name: 'edge', use: { ...devices['Desktop Edge'], channel: 'msedge' } }] : []),
  ],
  // For all the iPhones together there is one already.
  webServer: process.env.E2E_ORIGIN ? undefined : [
    serve(/Serving the site at (?<E2E_ORIGIN>http:\/\/127\.0\.0\.1:\d+)/),
    // The one of before, for the test that goes from there to this one (`upgrade.spec.ts`).
    ...(process.env.E2E_EARLIER ? [serve(/Serving the site at (?<E2E_EARLIER_ORIGIN>http:\/\/127\.0\.0\.1:\d+)/, { E2E_SITE: process.env.E2E_EARLIER })] : []),
  ],
});

/** The name in the pattern is that of the variable in which the tests find the address. */
function serve(stdout: RegExp, env?: Record<string, string>) {
  return { command: 'node packages/e2e/src/serve.ts', env, wait: { stdout }, gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 10_000 } };
}
