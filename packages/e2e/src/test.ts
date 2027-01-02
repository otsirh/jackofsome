import { writeFile } from 'node:fs/promises';
import { expect, test as base } from '@playwright/test';
import { takeUnlike } from './expect.ts';
import { Guard } from './guard.ts';
import { beLikeAnIphone } from './iphone.ts';
import { Looks } from './looks.ts';
import { png } from './samples/pictures.ts';
import { Site } from './site.ts';
import { Twins } from './translated.ts';

interface PerTest {
  site: Site;
  twins: Twins;
  guard: Guard;
  pictures: void;
}

interface PerWorker {
  looks: Looks;
}

/** Playwright's own `test`, with the site at hand and a guard over every page. */
export const test = base.extend<PerTest, PerWorker>({
  // In every test, whether it asks for this or not.
  guard: [
    async ({ context, baseURL }, use, testInfo) => {
      const guard = await Guard.watch(context, baseURL!);
      if (testInfo.project.name === 'phone') await beLikeAnIphone(context);
      await use(guard);
      // A test that stopped halfway may not have got to the problem it was waiting for.
      const isOver = testInfo.errors.length === 0;
      expect.soft(await guard.unexpected(), 'Problems on the page that this test does not expect').toEqual([]);
      if (isOver) await expect.poll(() => guard.missing(), { message: 'Problems that this test expects, and that never came', timeout: 5000 }).toEqual([]);
      // Nobody waits any more for what a test has held back or still fetches. A page in `testInOldest` may not know how.
      for (const page of context.pages()) await page.unrouteAll?.({ behavior: 'ignoreErrors' });
    },
    { auto: true, box: true },
  ],
  // If a test fails because two looks differ, they are files beside the screenshot, to be opened with anything.
  pictures: [
    async ({}, use, testInfo) => {
      takeUnlike();
      await use();
      if (testInfo.errors.length === 0) return;
      for (const [name, look] of Object.entries(takeUnlike())) {
        const path = testInfo.outputPath(`${name}.png`);
        await writeFile(path, png(name, look.width, look.height, (x, y) => look.at(x, y)).bytes);
        testInfo.attachments.push({ name, path, contentType: 'image/png' });
      }
    },
    { auto: true, box: true },
  ],
  site: async ({ page, guard, isMobile }, use) => use(new Site(page, guard, isMobile)),
  twins: async ({ context, page, site, guard, browserName, isMobile }, use) => {
    const other = await context.newPage();
    // Chrome for the iPhone has the engine of Safari, and translates as it does everywhere.
    const translator = browserName === 'firefox' ? 'Firefox' : browserName === 'webkit' && !isMobile ? 'Safari' : 'Chrome';
    await use(new Twins({ page, site }, { page: other, site: new Site(other, guard, isMobile) }, translator));
  },
  looks: [
    async ({ browser }, use) => {
      const looks = new Looks(browser);
      await use(looks);
      await looks.close();
    },
    { scope: 'worker' },
  ],
});
