import { createRequire } from 'node:module';
import type { BrowserContext, BrowserType, Page } from '@playwright/test';
import { test } from './test.ts';

/** The one that the tests run in now, if it is one of the oldest (`container.ts`) and does not understand today's Playwright. */
export const OLD_ENGINE = (['firefox', 'safari'] as const).find((browser) => browser === process.env.E2E_OLDEST);

/** From the Playwright of their time, which `npm ci --prefix packages/e2e/oldest` installs. */
const engineOf = (browser: 'firefox' | 'safari'): BrowserType =>
  createRequire(import.meta.url)(`../oldest/node_modules/${browser}`)[browser === 'safari' ? 'webkit' : browser];

/**
 * `test`, and in Firefox 115 and Safari 16.4 the same with a page from the Playwright of their time. Today's one does not know
 * what that is. So a test that is made with this has no `expect(locator)`, asks a page only for what Playwright has had since
 * 2022, and opens it by itself, because `site.open()` needs more. The rest of `site` does not.
 */
export const testInOldest = OLD_ENGINE === undefined ? test : test.extend({
  context: async ({ baseURL, viewport, hasTouch, deviceScaleFactor, locale, timezoneId, serviceWorkers }, use) => {
    // Without a window, this WebKit writes no JPEG.
    const browser = await engineOf(OLD_ENGINE).launch({ headless: OLD_ENGINE !== 'safari' });
    const context = await browser.newContext({ baseURL, viewport, hasTouch, deviceScaleFactor, locale, timezoneId, serviceWorkers });
    context.setDefaultTimeout(15_000);
    context.on('page', (page) => page.on('pageerror', (error) => tellContext(context, page, error)));
    await use(context);
    await browser.close();
  },
  page: async ({ context }, use, testInfo) => {
    const page = await context.newPage();
    await use(page);
    // Playwright takes this picture only of pages that are its own.
    if (testInfo.errors.length > 0) await page.screenshot({ path: testInfo.outputPath('page.png') });
  },
});

/** The guard hears of errors from the context. At that time only the page told. */
function tellContext(context: BrowserContext, page: Page, error: Error): void {
  (context as unknown as NodeJS.EventEmitter).emit('weberror', { error: () => error, page: () => page });
}
