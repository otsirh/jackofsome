import { expect, pdf, png, rawPages, rawPdf, stream, test, type Locator, type Page, type Site } from '@jackofsome/e2e';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** As wide as phones, as half a screen, and as laptops. In one language or another the buttons have just enough room in each. */
const PHONES = [320, 360, 375, 390];
const HALVES = [540, 740];
const LAPTOPS = [820, 900, 1024, 1100, 1180, 1280, 1366];

/** How far down something begins in windows of these widths, in every language. No button may have words in it that stick out of it. */
async function tops(page: Page, site: Site, thing: Locator, widths = [...PHONES, ...HALVES, ...LAPTOPS]): Promise<Record<string, number>> {
  const found: Record<string, number> = {};
  for (const lang of await site.languages()) {
    await site.chooseLanguage(lang);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 700 });
      const where = `${lang} at ${width}`;
      // From the top of the page and not of the window: what is selected stays in sight, and for that the page is scrolled.
      found[where] = await thing.evaluate((element) => Math.round(element.getBoundingClientRect().top + scrollY));
      expect(await page.locator('.toolbar button').evaluateAll(tooLong), where).toEqual([]);
    }
  }
  await site.chooseLanguage('en');
  return found;
}

/** Runs in the page. */
function tooLong(buttons: Element[]): (string | null)[] {
  // What is there for a screen reader alone is cut down to one pixel.
  const isSeen = ({ clientWidth, clientHeight }: Element) => clientWidth !== 1 || clientHeight !== 1;
  return buttons.filter((button) => {
    const outer = button.getBoundingClientRect();
    const words = [button, ...button.querySelectorAll('*')].filter(isSeen).flatMap(({ childNodes }) => [...childNodes]).filter((node) => node instanceof Text);
    return words.some((text) => {
      const range = new Range();
      range.selectNode(text);
      // The unseen margin of a letter may be over the edge.
      return [...range.getClientRects()].some((inner) =>
        inner.left < outer.left - 1 || inner.right > outer.right + 1 || inner.top < outer.top - 1 || inner.bottom > outer.bottom + 1);
    });
  }).map((button) => button.textContent);
}

// To measure takes a while, on a slow computer more than ten seconds. By then the page would say that something is long in coming.
// So here no seconds go by for it (`afterAwake()`).
test.beforeEach(({ page }) => page.addInitScript(() => void Object.assign(window, { setInterval: () => 0 })));

/** Such files of the site do not arrive until this is called. */
async function holdBack(page: Page, files: RegExp): Promise<() => void> {
  let letGo = () => {};
  const free = new Promise<void>((resolve) => (letGo = resolve));
  await page.route(files, async (route) => {
    await free;
    await route.continue();
  });
  return letGo;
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
  await expect(button(page, 'Copy')).toHaveText('Copied');
  expect(await tops(page, site, page.locator('canvas'))).toEqual(before);
});

test('the pages stay where they are while the button says that they are being saved', async ({ page, site }) => {
  // What makes the file.
  const letGo = await holdBack(page, /\/assets\/assemble-/);
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', ['One', 'Two']));
  const first = page.getByRole('listitem').first();
  const before = await tops(page, site, first);
  await site.download(async () => {
    await button(page, 'Download PDF').click();
    await expect(page.getByText('Saving…', { exact: true })).toBeVisible();
    expect(await tops(page, site, first)).toEqual(before);
    letGo();
  });
});

test('the pages stay where they are when they are selected', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(await pdf('contract.pdf', Array.from({ length: 12 }, (_, index) => `${index + 1}`)));
  const first = page.getByRole('listitem').first();
  // On a phone there is a row more, for what can be done with a part of them. The pages keep their place there because the page is moved along.
  const before = await tops(page, site, first, LAPTOPS);
  await button(page, 'Select all').click();
  await expect(page.getByText('Selected: 12')).toBeVisible();
  expect(await tops(page, site, first, LAPTOPS)).toEqual(before);
  await button(page, 'Clear selection').click();
  await first.getByRole('button', { name: /page 1/i }).first().click();
  expect(await tops(page, site, first, LAPTOPS)).toEqual(before);
});

test('a list of images stays where it is when the first one is done, and while all are put together', async ({ page, site }) => {
  test.slow();
  await site.open('/resize');
  const finishFirst = await site.holdNextFile();
  await site.drop([png('one.png', 60, 40), png('two.png', 60, 40)]);
  const list = page.getByRole('list');
  const before = await tops(page, site, list);
  const total = page.locator('.toolbar').getByRole('status');
  await finishFirst();
  await expect(total).toHaveText(/^\S+ kB, now \S+ kB/);
  await expect(button(page, 'Download all')).toBeEnabled();
  expect(await tops(page, site, list)).toEqual(before);

  const pack = await site.holdNextFile();
  await site.download(async () => {
    await button(page, 'Download all').click();
    await expect(page.getByText('Preparing…', { exact: true })).toBeVisible();
    expect(await tops(page, site, list)).toEqual(before);
    await pack();
  });
});

test('a list of PDFs stays where it is when the first one is smaller, and while all are put together', async ({ page, site }) => {
  test.slow();
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': JSON.stringify({ bytes: '90', unit: 'kb' }) } });
  // 20 kB of an older page were left in each.
  const loose = (name: string) => rawPdf(name, { ...rawPages(['Contract']), 6: stream('Old '.repeat(5000)) });
  await site.drop([loose('one.pdf'), loose('two.pdf')]);
  const list = page.getByRole('list');
  await expect(page.getByText('The file is already small enough.')).toHaveCount(2);
  const before = await tops(page, site, list);
  const total = page.locator('.toolbar').getByRole('status');
  await page.getByRole('textbox', { name: 'File up to' }).fill('10');
  await expect(total).toHaveText(/^\S+ kB, now \S+ kB/);
  await expect(button(page, 'Download all')).toBeEnabled();
  expect(await tops(page, site, list)).toEqual(before);

  const pack = await site.holdNextFile();
  await site.download(async () => {
    await button(page, 'Download all').click();
    await expect(page.getByText('Preparing…', { exact: true })).toBeVisible();
    expect(await tops(page, site, list)).toEqual(before);
    await pack();
  });
});

test('a form stays where it is while the button says what it waits for', async ({ page, site }) => {
  test.slow();
  const bringFont = await holdBack(page, /NotoSansArabic/);
  // What makes the file.
  const letGo = await holdBack(page, /\/assets\/export-/);
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  const paper = page.getByRole('region').first();
  await button(page, 'Text').click();
  await site.clickAt(paper.locator('[data-tool]'), [120, 400], 595);
  await page.keyboard.type('سلام');
  await page.keyboard.press('Escape');
  const before = await tops(page, site, paper);
  await site.download(async () => {
    await button(page, 'Download PDF').click();
    await expect(page.getByText('Loading font…', { exact: true })).toBeVisible();
    expect(await tops(page, site, paper)).toEqual(before);
    bringFont();
    await expect(page.getByText('Preparing…', { exact: true })).toBeVisible();
    expect(await tops(page, site, paper)).toEqual(before);
    letGo();
  });
});

test('a page with a box stays where it is while the button counts the pages', async ({ page, site }) => {
  test.slow();
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  const paper = page.getByRole('region').first();
  await site.drag(paper, [55, 70], [125, 110], 595);
  await expect(button(page, 'Download PDF')).toBeEnabled();
  const before = await tops(page, site, paper);
  const letGo = await site.holdNextFile();
  await site.download(async () => {
    await button(page, 'Download PDF').click();
    await expect(page.getByText('Page 1 of 1…', { exact: true })).toBeVisible();
    expect(await tops(page, site, paper)).toEqual(before);
    await letGo();
  });
});
