import sharp from 'sharp';
import { expect, heic, jpeg, pdf, png, quarters, readCameraNotes, readPdf, test as base, textFile, TOOLS, type Page, type Site, type TestFile } from '../src/index.ts';
import { IPHONE, testOnIphone } from '../src/onIphone.ts';
import { PAPER, read, reopen, seeDrawn } from '../src/savedFiles.ts';

/**
 * What people bring to the site from an iPhone, and do there with a finger, beside the rounds through every tool. It is for the Safari of
 * iPhones, like those (`every-tool.spec.ts`). In Chromium it only shows that it is right itself.
 */
const test = IPHONE ? testOnIphone : base;
test.beforeEach(({}, { project }) => test.skip(!IPHONE && project.name !== 'chromium', 'One browser is enough to show that'));
if (!IPHONE) test.use({ viewport: { width: 390, height: 760 }, hasTouch: true, deviceScaleFactor: 2 });

const COLORS = ['#c03030', '#30a050', '#3050c0', '#e0c040'] as const;
const INK = '#1c3296';

/** As an iPhone with a camera of 48 megapixels takes them. A sample made pixel by pixel would take too long. */
async function large(name: string): Promise<TestFile> {
  const [width, height] = [8064, 6048];
  const quarter = (background: string, index: number) => ({
    input: { create: { width: width / 2, height: height / 2, channels: 3, background } } as const, left: (index % 2) * (width / 2), top: Math.floor(index / 2) * (height / 2),
  });
  const bytes = await sharp({ create: { width, height, channels: 3, background: '#ffffff' } }).composite(COLORS.map(quarter)).jpeg().toBuffer();
  return { name, bytes };
}

/** Each quarter has its colour. Where a canvas is too large for a browser, it stays empty and says nothing. */
async function expectQuarters(file: TestFile, size: [width: number, height: number]): Promise<void> {
  const { width, height } = await sharp(file.bytes).metadata();
  expect([width, height]).toEqual(size);
  const look = await read(file, 800);
  COLORS.forEach((color, index) => expect(look.at(index % 2 ? 780 : 20, index < 2 ? 20 : 580), color).toBeColor(color, 12));
}

test('a photo from an iPhone keeps its colors, and no longer says where it was taken', async ({ page, site }) => {
  // In Display P3, with a map for brighter screens. In sRGB its colors are these, as near as they can come.
  const meant = ['#fb0000', '#00cc00', '#1733e5', '#ff9100'];
  const colors = quarters('#e61e1e', '#1ec828', '#1e32dc', '#f0961e');
  const photo = heic('IMG_0042.HEIC', 320, 240, colors, { displayP3: true, gainMap: 'apple', location: [42.6977, 23.3219], camera: 'Sample 1', taken: '2026:12:25 10:30:00' });
  expect(Buffer.from(photo.bytes).includes('Sample 1')).toBe(true);
  await page.goto('/resize');
  await site.give(photo);
  for (const format of ['JPG', 'PNG']) {
    await page.getByRole('button', { name: format, exact: true }).click();
    const saved = await site.download(page.getByRole('button', { name: 'Download', exact: true }));
    const look = await read(saved);
    expect([look.width, look.height]).toEqual([320, 240]);
    meant.forEach((color, index) => expect(look.at(index % 2 ? 300 : 20, index < 2 ? 20 : 220), `${color} in ${saved.name}`).toBeColor(color, 8));
    expect(Buffer.from(saved.bytes).includes('Sample 1')).toBe(false);
    if (format === 'JPG') expect(readCameraNotes(saved)).not.toMatchObject({ location: expect.anything() });
  }
});

test('a photo of 48 megapixels is scaled down, and saved as large as it was', async ({ page, site }) => {
  await page.goto('/resize');
  await site.give(await large('IMG_0048.JPG'));
  const download = page.getByRole('button', { name: 'Download', exact: true });
  await expectQuarters(await site.download(download), [8064, 6048]);
  await page.getByLabel('Longest side up to').fill('2000');
  await expectQuarters(await site.download(download), [2000, 1500]);
});

test('a photo of 48 megapixels is marked', async ({ page, site }) => {
  await page.goto('/annotate');
  await site.give(await large('IMG_0048.JPG'));
  const image = page.getByRole('img', { name: 'Image with annotations' });
  await image.waitFor();
  await page.getByRole('button', { name: 'Box', exact: true }).click();
  await site.drag(image, [500, 400], [700, 500], 800);
  const saved = await site.download(page.getByRole('button', { name: 'Download', exact: true }));
  await expectQuarters(saved, [8064, 6048]);
  const last = (await read(saved, 800)).part({ x: 400, y: 300, width: 400, height: 300 });
  expect(last.find('#e0261b', 60)).toBeNear({ x: 100, y: 100, width: 200, height: 100 }, 8);
});

test('a contract of 300 pages is read to its end, and filled in there', async ({ page, site }) => {
  await page.goto('/pdf-sign');
  await site.give(await pdf('contract.pdf', Array.from({ length: 300 }, (_, index) => `Page ${index + 1}`)));
  const sheet = (number: number) => page.getByRole('region', { name: `Page ${number}`, exact: true });
  await sheet(1).waitFor();
  // One screen after another, as a thumb does it.
  await page.evaluate(async () => {
    while (scrollY + innerHeight < document.documentElement.scrollHeight - 2) {
      scrollBy({ top: innerHeight * 0.8, behavior: 'instant' });
      await new Promise((later) => setTimeout(later, 40));
    }
  });
  await seeDrawn(sheet(300), '#000000');
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await site.clickAt(sheet(300).locator('[data-tool]'), [120, 300], PAPER);
  await page.keyboard.type('Read to the end');
  await page.keyboard.press('Escape');
  const { pages } = await readPdf(await site.download(page.getByRole('button', { name: 'Download PDF', exact: true })));
  expect(pages).toHaveLength(300);
  expect(pages[299]!.items.map(({ text }) => text)).toContain('Read to the end');
});

test('a signature is drawn with a finger', async ({ page, site }) => {
  await page.goto('/pdf-sign');
  await site.give(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('region', { name: 'Page 1', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Signature', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  for (const [from, to] of [[[40, 120], [140, 40]], [[140, 50], [240, 120]]] as const) await site.drag(dialog.locator('canvas'), [...from], [...to]);
  await dialog.getByRole('button', { name: 'Place signature' }).click();
  await dialog.waitFor({ state: 'hidden' });
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF', exact: true }));
  const ink = (await reopen(page, saved, INK)).find(INK, 40)!;
  expect(ink.width).toBeGreaterThan(50);
  expect(ink.height).toBeGreaterThan(15);
});

// The Safari of an iPhone tells nobody about these, so the page does it by itself. The others have `guard.spec.ts`.
test('what goes wrong there is heard of, also if nobody sees it', async ({ page, site }) => {
  test.skip(!IPHONE, 'Playwright tells of it');
  for (const problem of [/said aloud/, /left alone/, /thrown/, /^Missing file: .*nothing\.js$/, /^Content-Security-Policy: .*stranger\.js/]) site.expectError(problem);
  await page.goto('/json');
  await page.evaluate(() => {
    console.error('said aloud');
    void Promise.reject(new Error('left alone'));
    setTimeout(() => {
      throw new Error('thrown');
    });
    void fetch('/nothing.js');
    document.head.append(Object.assign(document.createElement('script'), { src: 'https://example.com/stranger.js' }));
  });
});

/** With something in it, each tool shows most of what it has. */
const FILLED: Record<string, (site: Site, page: Page) => Promise<void>> = {
  annotate: (site) => site.give(jpeg('photo.jpg', 600, 400)),
  diff: async (_site, page) => {
    await page.getByRole('textbox', { name: 'Old version' }).fill('Rent: 500\nTerm: one year\n');
    await page.getByRole('textbox', { name: 'New version' }).fill('Rent: 550\nTerm: one year\n');
    await page.getByRole('table').waitFor();
  },
  json: (site) => site.give(textFile('data.json', '{"name":"Ivan","id":12345678901234567890,"tags":["a",null]}')),
  resize: (site) => site.give([jpeg('photo.jpg', 600, 400), png('shot.png', 400, 300)]),
};

for (const tool of TOOLS) {
  test(`${tool} fits on the screen, also from the right to the left`, async ({ page, site }) => {
    await page.goto(`/${tool}`);
    await page.locator('main').waitFor();
    await site.expectToFit(`${tool}, empty`);
    await (FILLED[tool] ?? (async () => site.give(await pdf('contract.pdf', ['First', 'Second']))))(site, page);
    await expect.poll(() => page.locator('.dropzone').isVisible()).toBe(false);
    await site.expectToFit(tool);
  });
}
