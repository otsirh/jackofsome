import { expect, grain, jpeg, leaveRoom, pdf, rawPages, rawPdf, readPdf, readZip, stream, test, textOf, type Page, type Site } from '@jackofsome/e2e';
import { button, isAsked } from './atWork.ts';

// Chromium keeps what a page makes in a store that has little room in a private window, and says nothing when it is full
// (`blobs.ts` in the kit). Every tool goes its round without any room in `every-tool.spec.ts` of packages/e2e.

test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium makes files that have no room');

/** Of noise, so its size does not go by its colour. */
const photo = (index: number) => jpeg(`photo-${index}.jpg`, 600, 400, (x, y) => (y < 100 ? COLORS[index]! : grain(x, y)), { quality: 0.9 });
const COLORS = ['#c03030', '#30a050', '#3050c0', '#e0c040', '#a030a0', '#30a0a0', '#808080', '#f0f0f0'];
const notice = (page: Page) => page.getByRole('alert').filter({ hasText: 'The file could not be saved, because the browser has no room for it.' });
const jsonBox = (page: Page) => page.getByRole('textbox', { name: 'JSON' });
const longestSide = (page: Page) => page.getByLabel('Longest side up to');

/** The folders in the other place for files, and how many files are in each. */
const aside = (page: Page) => page.evaluate(async () => {
  const counts: number[] = [];
  for await (const folder of (await navigator.storage.getDirectory()).values()) {
    let count = 0;
    try {
      for await (const _ of (folder as FileSystemDirectoryHandle).keys()) count++;
      counts.push(count);
    } catch (error) {
      // It was taken away while it was looked at.
      if ((error as Error).name !== 'NotFoundError') throw error;
    }
  }
  return counts;
});

test('eight photos at once, and room for two of them', async ({ page, site, looks }) => {
  await leaveRoom(page, 120_000);
  await site.open('/resize');
  await site.give(COLORS.map((_, index) => photo(index)));
  await longestSide(page).fill('300');
  const files = readZip(await site.download(button(page, 'Download all')));
  expect(files.map(({ name }) => name)).toEqual(COLORS.map((_, index) => `photo-${index}.jpg`));
  for (const [index, file] of files.entries()) {
    const look = await looks.picture(file);
    expect([look.width, look.height]).toEqual([300, 200]);
    expect(look.at(150, 20), file.name).toBeColor(COLORS[index]!, 24);
  }
  // So much really had no room where it belongs.
  expect((await aside(page))[0]).toBeGreaterThan(5);
});

for (const [much, pieces] of [['next to nothing', 0], ['2 GB', 128]] as const) {
  test(`however often a photo is made anew, those before it do not take up its room, on a page that has ${much} already`, async ({ page, site, looks }) => {
    // For three of twelve: the new one, the last one, and the one before that, which React keeps. All others have to go.
    await leaveRoom(page, 120_000, { elsewhere: false });
    // As much as a few large photos. Nothing is written to it, so it takes up nothing here.
    await page.addInitScript((length) => void Object.assign(window, { held: Array.from({ length }, () => new ArrayBuffer(2 ** 24)) }), pieces);
    await site.open('/resize', { storage: { 'jackofsome:resize:form': JSON.stringify({ side: '300' }) } });
    await site.give(photo(0));
    for (let side = 300; side > 288; side--) {
      await longestSide(page).fill(String(side));
      await expect(page.getByText(`${side} × ${Math.round((side * 2) / 3)}`)).toBeVisible();
    }
    const look = await looks.picture(await site.download(button(page, 'Download')));
    expect([look.width, look.height]).toEqual([289, 193]);
    expect(look.at(150, 20)).toBeColor(COLORS[0]!, 24);
  });
}

test('if there is no room anywhere, the page says so, and the work is still there', async ({ page, site }) => {
  const setRoom = await leaveRoom(page, 0, { elsewhere: false });
  await site.open('/json');
  await jsonBox(page).fill('{"rent":500}');
  site.expectError(/noRoom/);
  await button(page, 'Download').click();
  await expect(notice(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Downloaded' })).toHaveCount(0);
  expect(await isAsked(page)).toBe(true);
  await site.expectToFit('the notice');
  await site.expectAccessible();

  // The person closes the other tabs, and presses once more.
  await setRoom(1e6);
  expect(textOf(await site.download(button(page, 'Download')))).toContain('"rent": 500');
  await expect(notice(page)).toHaveCount(0);
  expect(await isAsked(page)).toBe(false);
});

/**
 * Each of these is brought to a download for which something has to be made first: a picture, or an archive. The tools had words of
 * their own (`over`) for what became of it, and none of them was the reason.
 */
const MADE_ON_THE_WAY: Record<string, { path: string; begin: (page: Page, site: Site) => Promise<void>; download: string; over: string }> = {
  'a picture with something drawn on it': {
    path: '/annotate', download: 'Download', over: 'The image could not be saved',
    async begin(page, site) {
      await site.drop(photo(0));
      await button(page, 'Box').click();
      await site.drag(page.locator('canvas'), [100, 100], [300, 200], 600);
    },
  },
  'the picture of a page with a box on it': {
    path: '/pdf-redact', download: 'Download PDF', over: 'The file could not be saved',
    async begin(page, site) {
      await site.drop(await pdf('contract.pdf', ['The rent is 500', 'Signed']));
      await site.drag(page.getByRole('region', { name: 'Page 1' }), [40, 60], [300, 120], 595);
      await expect(page.locator('[data-box]')).toHaveCount(1);
    },
  },
  'several photos in an archive': {
    path: '/resize', download: 'Download all', over: 'Download them one by one',
    async begin(page, site) {
      await site.give([photo(0), photo(1)]);
      await longestSide(page).fill('300');
      await expect(page.getByText('300 × 200')).toHaveCount(2);
    },
  },
  'a page that is saved as a picture': {
    path: '/pdf-pages', download: 'Save as a picture', over: 'The file could not be saved',
    async begin(page, site) {
      await site.drop(spread);
      await button(page, 'Delete: Page 1').click();
      await button(page, 'Download PDF').click();
      await expect(button(page, 'Save as a picture')).toBeVisible();
    },
  },
};
/** A double page that a program has cut in two. Each half has all that was on it, and shows one side. */
const half = (left: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190 842] /CropBox [${left} 0 ${left + 595} 842] /Resources 3 0 R /Contents 5 0 R >>`;
const spread = rawPdf('spread.pdf', {
  ...rawPages(['', '']), 4: half(0), 5: stream('BT /F1 20 Tf 60 742 Td (Ivan) Tj 595 0 Td (Price list) Tj ET'), 6: half(595),
});

for (const [what, { path, begin, download, over }] of Object.entries(MADE_ON_THE_WAY)) {
  test(`the page says so as well if there was no room for ${what}`, async ({ page, site }) => {
    const setRoom = await leaveRoom(page, 1e7, { elsewhere: false });
    await site.open(path);
    await begin(page, site);
    await setRoom(0);
    site.expectError(/noRoom/);
    await button(page, download).click();
    await expect(notice(page)).toBeInViewport({ ratio: 1 });
    await expect(page.locator('main').getByText(over)).toHaveCount(0);

    await setRoom(1e7);
    await site.download(button(page, download));
    await expect(notice(page)).toHaveCount(0);
  });
}

test('the notice can be closed, and goes with the tool that it is about', async ({ page, site }) => {
  await leaveRoom(page, 0, { elsewhere: false });
  await site.open('/json');
  await jsonBox(page).fill('[1]');
  site.expectError(/noRoom/);
  await button(page, 'Download').click();
  await notice(page).locator('..').getByRole('button', { name: 'Close' }).click();
  await expect(notice(page)).toHaveCount(0);
  await button(page, 'Download').click();
  await expect(notice(page)).toBeVisible();
  page.on('dialog', (dialog) => dialog.accept());
  await site.follow('jackofsome');
  await expect(notice(page)).toHaveCount(0);
});

for (const [where, width] of [['of a wide page', 1280], ['of a narrow page', 390]] as const) {
  test(`whoever is at the end ${where} is led to it`, async ({ page, site }) => {
    await page.setViewportSize({ width, height: 800 });
    const setRoom = await leaveRoom(page, 1e7, { elsewhere: false });
    await site.open('/pdf-sign');
    await site.give(rawPdf('contract.pdf', rawPages(Array.from({ length: 12 }, (_, index) => `Page ${index + 1}`))));
    await button(page, 'Check').click();
    await site.clickAt(page.getByRole('region', { name: 'Page 12', exact: true }), [300, 300], 595);
    await expect(page.locator('[data-item]')).toHaveCount(1);
    await setRoom(0);
    site.expectError(/noRoom/);
    await button(page, 'Download PDF').click();
    await expect(notice(page)).toBeInViewport({ ratio: 1 });

    await setRoom(1e7);
    await site.download(button(page, 'Download PDF'));
    await expect(notice(page)).toHaveCount(0);
  });
}

test('a PDF that has no room cannot be made smaller, and the page says why', async ({ page, site }) => {
  const setRoom = await leaveRoom(page, 5e6, { elsewhere: false });
  await site.open('/pdf-compress');
  const scan = jpeg('scan.jpg', 800, 960, grain, { quality: 0.95 });
  await site.give(await pdf('scan.pdf', [{ draw: async (sheet, { doc }) => sheet.drawImage(await doc.embedJpg(scan.bytes), { x: 50, y: 100, width: 500, height: 600 }) }]));
  await expect(page.getByText('1 page', { exact: true })).toBeVisible();
  await setRoom(0);
  site.expectError(/noRoom/);
  await page.getByRole('combobox', { name: 'File up to' }).selectOption('kb');
  await page.getByRole('textbox', { name: 'File up to' }).fill('100');
  await expect(page.getByText('This file is too large for this browser. Try another browser or a smaller file.')).toBeVisible();
});

test.describe('nothing stays behind in the other place', () => {
  const put = async (page: Page, site: Site) => {
    await leaveRoom(page, 0);
    await site.open('/json');
    await jsonBox(page).fill('{"rent":500}');
    return site.download(button(page, 'Download'));
  };
  /** What the site has put there, as another page sees it that is no tool. */
  const look = async (page: Page) => {
    const other = await page.context().newPage();
    await other.goto('/licenses.txt');
    return { other, count: () => aside(other).then(({ length }) => length) };
  };

  test('once the page is left', async ({ page, site }) => {
    await page.clock.install();
    await put(page, site);
    const { count } = await look(page);
    expect(await count()).toBe(1);
    // Not within the minute in which the browser may still be saving.
    await page.clock.runFor(61_000);
    await page.goto('about:blank');
    await expect.poll(count).toBe(0);
  });

  test('of a page that the phone has ended, when the site is opened the next time', async ({ page, site }) => {
    expect(textOf(await put(page, site))).toContain('"rent": 500');
    const { other, count } = await look(page);
    // A page that did not come to take its folder away.
    await other.evaluate(async () => (await (await navigator.storage.getDirectory()).getDirectoryHandle('left', { create: true })).getFileHandle('file', { create: true }));
    expect(await count()).toBe(2);
    await other.goto('/json');
    await expect.poll(count).toBe(1);
    // That of the page that is still open is not touched.
    await jsonBox(page).fill('{"rent":550}');
    expect(textOf(await site.download(button(page, 'Download')))).toContain('"rent": 550');
  });
});

test('a large PDF is signed, though what it is made into has no room', async ({ page, site }) => {
  const scan = jpeg('scan.jpg', 1200, 1600, grain, { quality: 0.95 });
  const large = await pdf('contract.pdf', Array.from({ length: 3 }, (_, index) => ({
    text: `Page ${index + 1}`,
    draw: async (sheet, { doc }) => sheet.drawImage(await doc.embedJpg(scan.bytes), { x: 50, y: 50, width: 500, height: 600 }),
  })));
  // What draws the pages has its room, as it has on a phone, and the file has none.
  await leaveRoom(page, 4e6);
  await site.open('/pdf-sign');
  await site.give(large);
  const paper = page.getByRole('region', { name: 'Page 1', exact: true });
  await button(page, 'Text').click();
  await site.clickAt(paper.locator('[data-tool]'), [120, 60], 595);
  await page.keyboard.type('Agreed');
  await page.keyboard.press('Escape');
  const saved = await site.download(button(page, 'Download PDF'));
  expect(saved.bytes.length).toBeGreaterThan(1e6);
  expect((await readPdf(saved)).pages[0]!.text).toContain('Agreed');
});
