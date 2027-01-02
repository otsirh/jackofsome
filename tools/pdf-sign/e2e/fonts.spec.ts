import { expect, pdf, readPdf, test, type Page, type Site } from '@jackofsome/e2e';

const WIDTH = 595;
/** It is drawn with a font of its own. */
const ARABIC = 'سلام';
const DATE = 'Дата: 25.12.2026';

/** It also offers a choice in Chinese, whose font is thirty times as large as the others. */
const form = () => pdf('form.pdf', [{
  draw: (page, { doc, font }) => {
    doc.getForm().createTextField('name').addToPage(page, { x: 100, y: 682, width: 300, height: 20, font });
    const language = doc.getForm().createDropdown('language');
    language.addOptions(['English', '中文']);
    language.addToPage(page, { x: 100, y: 642, width: 300, height: 20, font });
  },
}]);

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const field = (page: Page) => page.getByRole('textbox', { name: 'name' });
const logo = (page: Page) => page.getByRole('link', { name: 'jackofsome' });

/** From the home page on. */
async function openForm(page: Page, site: Site) {
  await site.drop(await form());
  await button(page, 'Fill and sign PDF').click();
  await field(page).waitFor();
}

/** Writes on the page, that far from its top, and leaves the cursor in the text. */
async function write(page: Page, site: Site, y: number, text: string) {
  await button(page, 'Text').click();
  await site.clickAt(page.getByRole('region', { name: 'Page 1' }).locator('[data-tool]'), [120, y], WIDTH);
  await page.keyboard.type(text);
}

/** The fonts for documents that the page asks for, in this order, and whether anything at all is still on its way. */
function watch(page: Page) {
  const fonts: string[] = [];
  const awaited = new Set<unknown>();
  page.on('request', (request) => {
    awaited.add(request);
    const font = /\/(\w+)_400Regular-[^/]+\.ttf$/.exec(request.url())?.[1];
    if (font) fonts.push(font);
  });
  page.on('requestfinished', (request) => awaited.delete(request));
  page.on('requestfailed', (request) => awaited.delete(request));
  return { fonts, allIsHere: () => expect.poll(() => awaited.size, 'files that are still on their way').toBe(0) };
}

/** From now on the Arabic font does not arrive until it is let through. */
async function holdBack(page: Page) {
  let letThrough = () => {};
  const free = new Promise<void>((resolve) => (letThrough = resolve));
  const font = { requests: 0, letThrough };
  await page.route(/NotoSansArabic/, async (route) => {
    font.requests++;
    await free;
    await route.continue();
  });
  return font;
}

test('what was written is saved also when the connection is gone by then', async ({ page, site, context }) => {
  const { fonts, allIsHere } = watch(page);
  await site.open('/');
  await openForm(page, site);
  await field(page).fill('Мария Петрова');
  await write(page, site, 300, DATE);
  await write(page, site, 400, ARABIC);
  await expect.poll(() => fonts).toContain('NotoSansArabic');
  await allIsHere();

  await context.setOffline(true);
  const saved = await site.download(button(page, 'Download PDF'));
  const { pages: [first] } = await readPdf(saved);
  expect(first!.annotations[0]).toMatchObject({ field: 'name', value: 'Мария Петрова' });
  expect(first!.items.map(({ text }) => text)).toEqual([DATE, ARABIC]);
});

test('a font is fetched once, and only when something is written with it', async ({ page, site }) => {
  const { fonts } = watch(page);
  await site.open('/');
  await openForm(page, site);
  await field(page).fill('Мария Петрова');
  await site.download(button(page, 'Download PDF'));
  expect(fonts).toEqual(['Arimo']);

  await write(page, site, 400, ARABIC);
  await site.download(button(page, 'Download PDF'));
  expect(fonts).toEqual(['Arimo', 'NotoSansArabic']);

  // Both are still at hand for the next file.
  await logo(page).click();
  await openForm(page, site);
  await field(page).fill(ARABIC);
  const saved = await site.download(button(page, 'Download PDF'));
  expect((await readPdf(saved)).pages[0]!.annotations[0]).toMatchObject({ field: 'name', value: ARABIC });
  expect(fonts).toEqual(['Arimo', 'NotoSansArabic']);
});

test('a font that takes its time is waited for, and the button says so', async ({ page, site }) => {
  const font = await holdBack(page);
  await site.open('/');
  await openForm(page, site);
  await write(page, site, 400, ARABIC);
  const saved = await site.download(async () => {
    await button(page, 'Download PDF').click();
    await expect(page.getByText('Loading font…', { exact: true })).toBeDisabled();
    font.letThrough();
  });
  expect((await readPdf(saved)).pages[0]!.text).toBe(ARABIC);
});

test('a file that was left while a font was on its way is not saved', async ({ page, site }) => {
  const font = await holdBack(page);
  await site.open('/');
  await openForm(page, site);
  await write(page, site, 400, ARABIC);
  await button(page, 'Download PDF').click();
  await page.getByText('Loading font…', { exact: true }).waitFor();
  page.on('dialog', (dialog) => dialog.accept());
  await logo(page).click();
  await openForm(page, site);
  await field(page).fill(ARABIC);
  // Of the two only this one comes. The other would be a download that nobody asked for, and fail the test.
  const saved = await site.download(async () => {
    await button(page, 'Download PDF').click();
    font.letThrough();
  });
  expect((await readPdf(saved)).pages[0]).toMatchObject({ text: '', annotations: [{ field: 'name', value: ARABIC }, {}] });
});

test('without a connection the file waits, and is saved once when it is back, with what was written meanwhile', async ({ page, site, context }) => {
  const { allIsHere } = watch(page);
  await site.open('/');
  await openForm(page, site);
  await allIsHere();

  await context.setOffline(true);
  // Chromium and Safari have words of their own for it as well.
  site.expectError(/Error: offline|Failed to load resource/);
  await write(page, site, 300, ARABIC);
  await button(page, 'Download PDF').click();
  const message = page.getByRole('alert');
  await expect(message).toHaveText(
    'The file has not been saved yet. Your changes are still here. There is no connection. We will try again as soon as it is back.',
  );

  const font = await holdBack(page);
  await context.setOffline(false);
  await expect.poll(() => font.requests).toBe(1);
  // Every time the connection comes back is noticed, and all of them wait for the same font.
  await page.evaluate(() => [1, 2, 3].forEach(() => dispatchEvent(new Event('online'))));
  await write(page, site, 400, DATE);
  const saved = await site.download(async () => font.letThrough());
  expect((await readPdf(saved)).pages[0]!.items.map(({ text }) => text)).toEqual([ARABIC, DATE]);
  await expect(message).toBeHidden();
  expect(font.requests).toBe(1);
});

test('a font that comes while a text is being moved waits until that has its place', async ({ page, site, context }) => {
  const { allIsHere } = watch(page);
  await site.open('/');
  await openForm(page, site);
  await allIsHere();
  await context.setOffline(true);
  site.expectError(/Error: offline|Failed to load resource/);
  await write(page, site, 300, ARABIC);
  await button(page, 'Download PDF').click();
  await expect(page.getByRole('alert')).toContainText('There is no connection.');
  await button(page, 'Select').click();

  const font = await holdBack(page);
  await context.setOffline(false);
  await expect.poll(() => font.requests).toBe(1);
  const sheet = page.getByRole('region', { name: 'Page 1' });
  // No further: Chrome 109 scrolls to another place for it, and the mouse would leave the window.
  const saved = await site.download(() => site.drag(sheet, [110, 300], [110, 400], WIDTH, async () => {
    const arrived = page.waitForEvent('requestfinished');
    font.letThrough();
    await arrived;
    // Time enough to save the text where it was, or half way.
    await page.waitForTimeout(1000);
  }));
  const [text] = (await readPdf(saved)).pages[0]!.items;
  expect(text).toMatchObject({ text: ARABIC });
  // It was written at 300 and moved by 100.
  expect(text!.y).toBeGreaterThan(380);
});
