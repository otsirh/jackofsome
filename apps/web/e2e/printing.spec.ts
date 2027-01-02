import { ageBrowser, expect, pdf, png, readPdf, test, type Locator, type Page, type Site, type TestFile } from '@jackofsome/e2e';

for (const isOld of [false, true]) {
  test(`the home page is printed without what only a screen has${isOld ? ', in an old browser too' : ''}`, async ({ page, site }) => {
    if (isOld) await ageBrowser(page);
    await site.open('/');
    await site.onPaper('A4', async () => {
      await expect(page.getByRole('link', { name: 'jackofsome', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: /^Compare texts/ })).toBeVisible();
      await expect(page.locator('.dropzone')).toBeHidden();
      await expect(site.languageMenu).toBeHidden();
    });
    // With a tool it is the work that is wanted on paper.
    await page.getByRole('link', { name: /^Compare texts/ }).click();
    await page.getByRole('textbox').first().waitFor();
    await site.onPaper('A4', () => expect(page.getByRole('link', { name: 'jackofsome', exact: true })).toBeHidden());
  });
}

test('paper is white with dark letters, also when the system is dark', async ({ page, site }) => {
  await site.open('/diff', { scheme: 'dark' });
  await site.onPaper('A4', async () => {
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.locator('body')).toHaveCSS('color', 'rgb(20, 32, 42)');
  });
});

const contract = await pdf('contract.pdf', Array.from({ length: 60 }, (_, index) => `Clause ${index + 1}`));
/** What makes the page of a tool long. On paper that is only a sheet, or fewer pixels than on the screen. */
const LONG: Record<string, (page: Page, site: Site) => Promise<void>> = {
  annotate: (_, site) => site.drop(png('chat.png', 1170, 9000, '#ffffff')),
  async diff(page) {
    const lines = (word: string) => Array.from({ length: 300 }, (_, line) => (line % 9 === 0 ? `${word} ${line}` : `Line ${line}`)).join('\n');
    await page.locator('main textarea').first().fill(lines('Item'));
    await page.locator('main textarea').last().fill(lines('Entry'));
  },
  json: (page) => page.locator('main textarea').fill(JSON.stringify(Array.from({ length: 300 }, (_, id) => ({ id })))),
  'pdf-pages': (_, site) => site.drop(contract),
  'pdf-redact': (_, site) => site.drop(contract),
  'pdf-sign': (_, site) => site.drop(contract),
};
const size = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight);
const top = (page: Page) => page.evaluate(() => window.scrollY);

for (const [tool, fill] of Object.entries(LONG)) {
  test(`whoever has printed, or only had a look at how it would be, is still at the same place: ${tool}`, async ({ page, site, browserName }) => {
    // In a window of this width a picture is exactly as wide as the paper.
    await page.setViewportSize({ width: 834, height: 700 });
    await site.open(`/${tool}`);
    await fill(page, site);
    await expect.poll(() => size(page)).toBeGreaterThan(3000);
    // Firefox brings the end of a text that was put in into sight, and may do so a little later.
    await site.comeToRest();
    await page.evaluate(() => window.scrollTo({ top: Math.round(document.documentElement.scrollHeight * 0.6), behavior: 'instant' }));
    // A page hears of a scroll in the next frame.
    await page.waitForTimeout(200);
    const before = await top(page);
    expect(before).toBeGreaterThan(1500);

    for (const [engine, wait, late] of [['a computer', 0, null], ['an iPhone', 1300, 182]] as const) {
      // An iPhone leaves the page scrolled only as far as the paper went, a little after it has said that all is over (seen in iOS 27.3).
      const over = await page.evaluateHandle((late) => ({
        yet: new Promise<void>((done) => {
          window.addEventListener('afterprint', () => setTimeout(() => {
            if (late !== null) window.scrollTo({ top: late, behavior: 'instant' });
            done();
          }, 50), { once: true });
        }),
      }), late);
      await site.onPaper('A4', async () => {
        // It takes a while to choose a printer. Whatever happens in the window meanwhile, nothing is where it was.
        await page.waitForTimeout(wait);
        await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
      });
      await over.evaluate(({ yet }) => yet);
      await site.comeToRest();
      expect(await top(page), engine).toBeCloseTo(before, 0);
    }

    // What Chromium itself does, and nobody else lets a test see that.
    if (browserName !== 'chromium') return;
    await site.print();
    await site.comeToRest();
    expect(await top(page), 'really printed').toBeCloseTo(before, 0);
  });
}

test('whoever scrolls right after printing is not taken back', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(contract);
  await expect.poll(() => size(page)).toBeGreaterThan(3000);
  await site.onPaper('A4', async () => {});
  await page.keyboard.press('PageDown');
  await expect.poll(() => top(page)).toBeGreaterThan(200);
});

test('on a slow phone too whoever has printed is still at the same page of a document, and stays there when it is made larger', async ({ page, site }) => {
  // No frame comes there while the page is on the paper. Only when it is on the screen again it hears that the paper has scrolled it,
  // and the browser has not said by then that all is over.
  await page.addInitScript(() => {
    const paper = matchMedia('print');
    let isScrolled = false;
    window.addEventListener('scroll', (event) => {
      if (!paper.matches) return;
      event.stopImmediatePropagation();
      isScrolled = true;
    }, true);
    window.addEventListener('afterprint', () => isScrolled && window.dispatchEvent(new Event('scroll')), true);
    window.ResizeObserver = class extends ResizeObserver {
      constructor(tell: ResizeObserverCallback) {
        super((news, observer) => paper.matches || tell(news, observer));
      }
    };
  });
  await page.setViewportSize({ width: 834, height: 700 });
  await site.open('/pdf-sign');
  await site.drop(contract);
  const sheet = page.getByRole('region', { name: 'Page 30', exact: true });
  await sheet.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await site.comeToRest();
  const before = await top(page);
  await site.onPaper('A4', async () => {});
  await site.comeToRest();
  expect(await top(page)).toBeCloseTo(before, 0);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect.poll(() => top(page), 'The pages above it are larger now').toBeGreaterThan(before + 100);
  await expect(sheet).toBeInViewport({ ratio: 0.3 });
});

const photo = png('photo.png', 400, 300, '#3a6ea5');
const GIVEN: [tool: string, ...files: TestFile[]][] = [
  ['annotate', photo], ['pdf-compress', contract], ['pdf-compress', contract, contract], ['pdf-pages', contract],
  ['pdf-redact', contract], ['pdf-sign', contract], ['resize', photo, photo],
];
for (const [tool, ...files] of GIVEN) {
  test(`what only a screen needs is not printed: ${tool}, files: ${files.length}`, async ({ page, site }) => {
    await site.open(`/${tool}`);
    await site.drop(files);
    await page.locator('.toolbar').waitFor();
    await site.onPaper('A4', async () => {
      expect(await page.evaluate(() => [...document.querySelectorAll('button, input, select, textarea')]
        .filter((element) => element.checkVisibility()).map((element) => element.outerHTML)), 'to be pressed or filled in').toEqual([]);
      // An iPhone prints backgrounds too, and all of the paper around a picture was gray.
      expect(await page.evaluate(() => [...document.querySelectorAll('*')].filter((element) => (
        element.checkVisibility() && !['rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'].includes(getComputedStyle(element).backgroundColor)
      )).map((element) => element.outerHTML)), 'with a background').toEqual([]);
      // Where all of it is there to be pressed, it leaves no empty line and no border either.
      if (await page.locator('.files-total').count() > 0) return;
      expect(await page.locator('.toolbar').evaluate((element) => element.getBoundingClientRect().height), 'height of the toolbar').toBe(0);
    });
  });
}

const LONG_NAME = 'A-name-without-a-space-that-has-no-room-in-a-line-'.repeat(4);
/** How many lines a name takes. */
const linesOf = (name: Locator) => name.evaluate((element) => element.getBoundingClientRect().height / parseFloat(getComputedStyle(element).lineHeight));

for (const [tool, file, ending] of [['pdf-compress', contract, 'pdf'], ['resize', photo, 'png']] as const) {
  test(`a list of files is printed as a list, with their whole names, and no file is parted between two sheets: ${tool}`, async ({ page, site, browserName }) => {
    await site.open(`/${tool}`);
    await site.drop(Array.from({ length: 24 }, (_, index) => ({ ...file, name: `${LONG_NAME}${index}.${ending}` })));
    const rows = page.locator('.file-row');
    await expect(rows).toHaveCount(24);
    await rows.nth(12).evaluate((row) => row.scrollIntoView({ behavior: 'instant' }));
    await page.waitForTimeout(200);
    for (const sheet of ['A4', 'A5'] as const) {
      await site.onPaper(sheet, async () => {
        expect(await linesOf(page.locator('.file-name').last()), sheet).toBeGreaterThan(1.5);
        // The sizes of all files together come first, where the list begins, and do not lie over the file that the page was scrolled to.
        // All of them at the same moment: a row gets lower once its file is done.
        const [total, first, second] = await page.evaluate(() => (
          [document.querySelector('.files-total')!, ...document.querySelectorAll('.file-row')].map((element) => element.getBoundingClientRect().toJSON() as DOMRect)
        )) as [DOMRect, DOMRect, DOMRect];
        expect(total.y + total.height, sheet).toBeLessThanOrEqual(first.y);
        expect(total.x, sheet).toBeCloseTo(first.x, 0);
        // Of the bar that they stand in on a phone neither the room nor the lines around it are left.
        expect(await page.locator('.files-total').evaluate((element) => element.parentElement!.getBoundingClientRect().height), sheet).toBeCloseTo(total.height, 0);
        expect(second.y - first.y - first.height, `room between two files on ${sheet}`).toBeGreaterThan(4);
        // In a grid Safari parts a row between two sheets, whatever `break-inside` says (seen in macOS 27). No other browser does.
        expect(await rows.first().evaluate((row) => {
          const around: string[] = [];
          for (let element = row.parentElement; element; element = element.parentElement) around.push(getComputedStyle(element).display);
          return around.filter((display) => /grid|flex/.test(display));
        }), sheet).toEqual([]);
      });
    }

    if (browserName !== 'chromium') return;
    const { pages } = await readPdf(await site.print());
    // What comes after the list may begin on one sheet and end on the next.
    const others = pages.slice(1).filter(({ text }) => text.includes('A-name'));
    expect(others.length).toBeGreaterThan(1);
    for (const { text } of others) expect(text).toMatch(/^\s*A-name/);
  });
}

test('of a single file the whole name is printed as well', async ({ page, site }) => {
  await site.open('/pdf-compress');
  await site.drop({ ...contract, name: `${LONG_NAME}.pdf` });
  const name = page.getByText(LONG_NAME);
  await expect(name).toBeVisible();
  expect(await linesOf(name), 'on the screen').toBeLessThan(1.5);
  await site.onPaper('A4', async () => expect(await linesOf(name)).toBeGreaterThan(1.5));
});
