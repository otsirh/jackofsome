import type { BrowserContext, Page } from '@playwright/test';
import { Host } from './host.ts';
import { IphonePage } from './iphonePage.ts';
import { Simulator } from './simulators.ts';
import { test } from './test.ts';

/** The iPhone that the tests run on now, if they do so (`tryIphones.ts`). */
export const IPHONE = process.env.E2E_IPHONE;

/**
 * `test` in the Safari of an iPhone. What its page can do is in `iphonePage.ts`, and that is all that such a test may ask for. So it has
 * no `expect(locator)`, and opens the page by itself, like one that is made with `testInOldest`.
 */
export const testOnIphone = test.extend<object, { iphone: IphonePage }>({
  iphone: [
    async ({}, use) => {
      const host = await Host.start(process.env.E2E_ORIGIN!);
      await use(new IphonePage(host, new Simulator(IPHONE!)));
      await host.stop();
    },
    { scope: 'worker' },
  ],
  context: async ({ iphone }, use) => {
    await iphone.begin();
    await use(iphone.around as unknown as BrowserContext);
  },
  page: async ({ iphone }, use, testInfo) => {
    iphone.around.emit('page', iphone);
    await use(iphone as unknown as Page);
    if (testInfo.errors.length > 0) await iphone.screenshot({ path: testInfo.outputPath('page.png') });
  },
});
