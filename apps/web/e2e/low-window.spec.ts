import { expect, grain, jpeg, pdf, png, rawPages, rawPdf, stream, test, type Page, type Site } from '@jackofsome/e2e';
import type { Lang } from '@jackofsome/kit';

const photo = png('photo.png', 600, 400, '#ffffff');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** The tools in which something stays at the top of the page, each with as much in it as there can be. */
const AT_WORK: Record<string, (page: Page, site: Site) => Promise<void>> = {
  async annotate(page, site) {
    await site.drop(photo);
    await button(page, 'Box').click();
    await site.drag(page.locator('canvas'), [50, 50], [300, 200], 600);
  },
  async json(page) {
    await page.getByRole('textbox').fill('{"a name": 1}');
    await button(page, 'a name: 1').click();
  },
  async 'pdf-compress'(page, site) {
    // Each with something in it that nothing on its page needs.
    await site.drop(['contract.pdf', 'annex.pdf'].map((name) => rawPdf(name, { ...rawPages(['One']), 6: stream('Old '.repeat(5000)) })));
    await page.getByRole('textbox', { name: 'File up to' }).fill('10 kB');
    await expect(button(page, 'Download all')).toBeEnabled();
  },
  async 'pdf-pages'(page, site) {
    await site.drop(await pdf('contract.pdf', ['One', 'Two', 'Three']));
    await page.getByRole('button', { name: 'Page 2. ' }).click();
    await expect(button(page, 'Keep only selected')).toBeVisible();
  },
  async 'pdf-redact'(page, site) {
    await site.drop(await pdf('contract.pdf', ['One', 'Two']));
    await button(page, 'Box').click();
    await expect(button(page, 'Undo')).toBeEnabled();
  },
  async 'pdf-sign'(page, site) {
    await site.drop(await pdf('form.pdf', [{
      draw: (sheet, { doc }) => doc.getForm().createTextField('name').addToPage(sheet, { x: 60, y: 700, width: 200, height: 24 }),
    }]));
    await expect(button(page, 'Change signature')).toBeVisible();
  },
  async resize(page, site) {
    await site.drop([jpeg('garden.jpg', 800, 600, grain), photo]);
    await expect(button(page, 'Download all')).toBeEnabled();
  },
};
const signature = `data:image/png;base64,${Buffer.from(png('signature.png', 300, 100, '#1c3296').bytes).toString('base64')}`;
const storage = { 'jackofsome:pdf-sign:signature': JSON.stringify({ src: signature }) };

/** The height of what stays at the top of the window, however far the page is scrolled. */
const staying = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll<HTMLElement>('main *')].filter((element) => element.offsetHeight > 0 && getComputedStyle(element).position === 'sticky')
    .reduce((sum, element) => sum + element.offsetHeight, 0));

const SIZES = [
  // Phones lying on their side: one as large as most, a small one, and one of that size whose owner has everything shown larger.
  { width: 874, height: 402, most: 60 },
  { width: 667, height: 375, most: 60 },
  { width: 568, height: 320, most: 60 },
  // What is left of a window of 1280 by 1024 pixels for a person who enlarges the page to 400 %. Here even one row is too much.
  { width: 320, height: 256, most: 0 },
];

for (const [tool, work] of Object.entries(AT_WORK)) {
  test(`a low window is left to the work in ${tool}`, async ({ page, site, isMobile }) => {
    test.skip(isMobile, 'It has the engine of Safari, and that one has had its turn');
    test.slow();
    await site.open(`/${tool}`, { storage });
    await work(page, site);
    for (const { width, height, most } of SIZES) {
      await page.setViewportSize({ width, height });
      const taken: [Lang, number][] = [];
      for (const lang of await site.languages()) {
        await site.chooseLanguage(lang);
        taken.push([lang, await staying(page)]);
      }
      // If nothing at all stayed where there is room for a row, the tools would be out of reach.
      expect.soft(taken.filter(([, pixels]) => pixels > most || (most > 0 && pixels === 0)), `What stays at the top at ${width} by ${height}`).toEqual([]);
      await site.chooseLanguage('en');
      if (most > 0) await site.expectToFit(`${tool} at ${width} by ${height}`);
    }
  });
}

test('in a low window the colors of annotate are beside the image, and stay there', async ({ page, site, looks, isMobile }) => {
  test.skip(isMobile, 'It has the engine of Safari, and that one has had its turn');
  await page.setViewportSize({ width: 667, height: 375 });
  await site.open('/annotate');
  await site.drop(png('page.png', 600, 1200, '#ffffff'));
  await button(page, 'Box').click();
  await button(page, 'Blue').click();
  // From the edge that is next to them.
  await site.drag(page.locator('canvas'), [4, 40], [300, 200], 600);
  const saved = await site.download(button(page, 'Download'));
  expect((await looks.picture(saved)).find('#1f62e0', 40)).toBeNear({ x: 4, y: 40, width: 296, height: 160 }, 10);

  await page.mouse.wheel(0, 400);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
  for (const name of ['Arrow', 'Undo', 'Red', 'Thick', 'Copy']) await expect(button(page, name)).toBeInViewport({ ratio: 1 });
});

test('in a low window all of the page that the keyboard goes to is seen', async ({ page, site, isMobile }) => {
  test.skip(isMobile, 'It has the engine of Safari, and that one has had its turn');
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven']));
  // Two large windows of people who do not see well: one of 1280 by 720 pixels, enlarged to 200 %, and one of 1280 by 1024, enlarged to 400 %.
  for (const [width, height] of [[640, 360], [320, 256]] as const) {
    await page.setViewportSize({ width, height });
    for (const number of [7, 5, 3, 1]) {
      const sheet = page.getByRole('button', { name: `Page ${number}. ` });
      await site.tabTo(sheet);
      await expect(sheet, `${width} by ${height}`).toBeInViewport({ ratio: 1 });
      const [box, bar] = [(await sheet.boundingBox())!, (await page.getByRole('toolbar').boundingBox())!];
      expect(box.y, `Page ${number} at ${width} by ${height}`).toBeGreaterThanOrEqual(bar.y + bar.height);
    }
  }
});

test.describe('on a phone', () => {
  test.skip(({ browserName }) => browserName === 'firefox', 'A test cannot make it a phone');
  test.use({ isMobile: true, hasTouch: true });

  test('nothing moves while somebody types and the keyboard takes a part of the window', async ({ page, site }) => {
    for (const [width, height, keyboard] of [[390, 760, 330], [844, 340, 190]] as const) {
      for (const tool of ['json', 'pdf-compress', 'pdf-sign', 'resize']) {
        // Opened in this window, a page has nothing to adapt to any more.
        await page.setViewportSize({ width, height });
        await site.open(`/${tool}`, { storage });
        await AT_WORK[tool]!(page, site);
        await page.getByRole('textbox').first().focus();
        const places = () => page.evaluate(() => {
          // A browser may well scroll to the field.
          scrollTo(0, 0);
          return [...document.querySelectorAll('main :is(button, input, select, textarea)')].map((control) => {
            const { x, y, width, height } = control.getBoundingClientRect();
            return [x, y, width, height].map(Math.round).join(' ');
          });
        });
        const before = [await staying(page), await places()];
        await page.setViewportSize({ width, height: height - keyboard });
        expect([await staying(page), await places()], `${tool} at ${width} by ${height}`).toEqual(before);
      }
    }
  });
});
