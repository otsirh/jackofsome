import { expect, pdf, png, test, type Locator, type Page, type Site } from '@jackofsome/e2e';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** How far down something begins in windows as wide as those of phones. In one language or another the buttons have just enough room in each. */
async function tops(page: Page, site: Site, thing: Locator): Promise<Record<string, number>> {
  const found: Record<string, number> = {};
  for (const lang of await site.languages()) {
    await site.chooseLanguage(lang);
    for (const width of [320, 360, 375, 390]) {
      await page.setViewportSize({ width, height: 700 });
      found[`${lang} at ${width}`] = (await thing.boundingBox())!.y;
    }
  }
  await site.chooseLanguage('en');
  return found;
}

test('an image stays where it is while the button says that it was copied', async ({ page, site }) => {
  await page.clock.install();
  await page.addInitScript(() => void (navigator.clipboard.write = async () => {}));
  await site.open('/annotate');
  await site.drop(png('photo.png', 600, 400, '#ffffff'));
  const before = await tops(page, site, page.locator('canvas'));
  // The button would say it for two seconds. With the clock stopped, it goes on doing so.
  await page.clock.pauseAt('2100-01-01');
  await button(page, 'Copy').click();
  await expect(button(page, 'Copied')).toBeVisible();
  expect(await tops(page, site, page.locator('canvas'))).toEqual(before);
});

test('the pages stay where they are while the button says that they are being saved', async ({ page, site }) => {
  // The part of the tool that makes the file does not arrive until it is let go.
  let letGo = () => {};
  const free = new Promise<void>((resolve) => (letGo = resolve));
  await page.route(/\/assets\/assemble-/, async (route) => {
    await free;
    await route.continue();
  });
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['One', 'Two']));
  const first = page.getByRole('listitem').first();
  const before = await tops(page, site, first);
  await site.download(async () => {
    await button(page, 'Download PDF').click();
    await expect(button(page, 'Saving…')).toBeVisible();
    expect(await tops(page, site, first)).toEqual(before);
    letGo();
  });
});
