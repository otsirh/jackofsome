import { expect, grain, jpeg, pdf, png, readPdf, readZip, test, textOf, type Locator, type Page, type Site } from '@jackofsome/e2e';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/**
 * Presses once more, as the second click of a double click. The system counts them, by the speed that the person has set
 * there, and the browser passes the count on. So it does not matter how long the test takes between the two.
 */
async function pressAgain(page: Page, download: Locator) {
  // While the file is being made, the button is off, and this would press nothing.
  await expect(download).toBeEnabled();
  await download.hover();
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
}

// A second copy would be a download that nobody asked for, and the test fails by itself. So that none can come too late
// for that, each test then changes something and saves again: the copy would be there first.

test.describe('a double click on "Download" gives one file, and what has changed since then is another', () => {
  test('json', async ({ page, site }) => {
    const download = button(page, 'Download');
    await site.open('/json');
    await page.getByRole('textbox', { name: 'JSON' }).fill('[1,2]');
    const first = await site.download(() => download.dblclick());
    await button(page, 'One line').click();
    const second = await site.download(download);
    expect([first, second].map(textOf)).toEqual(['[\n  1,\n  2\n]', '[1,2]']);
  });

  test('annotate', async ({ page, site, looks }) => {
    const download = button(page, 'Download');
    await site.open('/annotate');
    await site.drop(png('shot.png', 600, 400));
    const first = await site.download(() => download.dblclick());
    await button(page, 'Box').click();
    await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 100], [300, 200], 600);
    const second = await site.download(download);
    const boxes = [await looks.picture(first), await looks.picture(second)].map((look) => look.find('#e0261b') !== null);
    expect(boxes).toEqual([false, true]);
  });

  test('resize', async ({ page, site }) => {
    const download = button(page, 'Download');
    await site.open('/resize');
    await site.drop(png('one.png', 60, 40));
    const first = await site.download(() => download.dblclick());
    await button(page, 'PNG').click();
    const second = await site.download(download);
    expect([first.name, second.name]).toEqual(['one.jpg', 'one.png']);
  });

  test('pdf-compress', async ({ page, site }) => {
    const download = button(page, 'Download');
    const scan = jpeg('scan.jpg', 800, 600, grain, { quality: 0.95 });
    await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"800","unit":"kb"}' } });
    await site.drop(await pdf('heavy.pdf', [{ draw: async (page, { doc }) => page.drawImage(await doc.embedJpg(scan.bytes), { width: 500, height: 375 }) }]));
    const first = await site.download(() => download.dblclick());
    await page.getByRole('textbox', { name: 'File up to' }).fill('200');
    const second = await site.download(download);
    expect(first.bytes.length).toBeGreaterThan(200_000);
    expect(second.bytes.length).toBeLessThanOrEqual(200_000);
  });
});

test.describe('that holds for a file that takes a moment to be made, and has the time in it', () => {
  /** The same work, saved again a few seconds later, is not the same file byte for byte. */
  const twice = async (page: Page, site: Site, download: Locator) => {
    await page.clock.setFixedTime('2026-12-25T10:00:00');
    const file = await site.download(download);
    await page.clock.setFixedTime('2026-12-25T10:00:05');
    await pressAgain(page, download);
    // Not in the middle of it: once it is done, a message may move the page that the test draws on.
    await expect(download).toBeEnabled();
    return file;
  };

  test('pdf-pages', async ({ page, site }) => {
    const download = button(page, 'Download PDF');
    await site.open('/pdf-pages');
    await site.drop(await pdf('contract.pdf', ['First', 'Second']));
    const first = await twice(page, site, download);
    await button(page, 'Delete: Page 1').click();
    const second = await site.download(download);
    const pages = await Promise.all([first, second].map(async (file) => (await readPdf(file)).pages.map(({ text }) => text)));
    expect(pages).toEqual([['First', 'Second'], ['Second']]);
  });

  test('pdf-redact', async ({ page, site, looks }) => {
    const download = button(page, 'Download PDF');
    const paper = page.getByRole('region', { name: 'Page 1', exact: true });
    await site.open('/pdf-redact');
    await site.drop(await pdf('contract.pdf', ['First']));
    await site.drag(paper, [50, 300], [200, 400], 595);
    const first = await twice(page, site, download);
    await site.drag(paper, [300, 300], [400, 400], 595);
    const second = await site.download(download);
    expect((await looks.pdf(first)).at(350, 350)).toBeColor('#ffffff');
    expect((await looks.pdf(second)).at(350, 350)).toBeColor('#000000');
  });

  test('pdf-sign', async ({ page, site, looks }) => {
    const download = button(page, 'Download PDF');
    const layer = page.getByRole('region', { name: 'Page 1', exact: true }).locator('[data-tool]');
    await site.open('/pdf-sign');
    await site.drop(await pdf('contract.pdf', ['First']));
    await button(page, 'Check').click();
    await site.clickAt(layer, [100, 300], 595);
    const first = await twice(page, site, download);
    await site.clickAt(layer, [300, 300], 595);
    const second = await site.download(download);
    const mark = { x: 270, y: 270, width: 60, height: 60 };
    expect((await looks.pdf(first)).part(mark)).toLookLike('#ffffff');
    expect((await looks.pdf(second)).part(mark)).not.toLookLike('#ffffff');
  });

  test('resize, with several images', async ({ page, site }) => {
    const download = button(page, 'Download all');
    await site.open('/resize');
    await site.drop(['one', 'two', 'three'].map((name) => png(`${name}.png`, 60, 40)));
    const first = await twice(page, site, download);
    await button(page, 'Remove: three.png').click();
    const second = await site.download(download);
    expect([first, second].map((archive) => readZip(archive).length)).toEqual([3, 2]);
  });
});

test('two pictures are two files, also when they have the same name and are saved one right after the other', async ({ page, site, looks }) => {
  await site.open('/resize');
  await site.drop(['#e0261b', '#1c3296'].map((paint) => png('photo.png', 60, 40, paint)));
  const download = button(page, 'Download: photo.png');
  const red = await site.download(download.first());
  const blue = await site.download(download.last());
  expect([red.name, blue.name]).toEqual(['photo.jpg', 'photo.jpg']);
  expect((await looks.picture(red)).at(30, 20)).toBeColor('#e0261b');
  expect((await looks.picture(blue)).at(30, 20)).toBeColor('#1c3296');
});

test('pressed twice with a key or a finger it gives one file too, and a few seconds later another one', async ({ page, site, hasTouch }) => {
  await page.clock.install();
  await site.open('/json');
  await page.getByRole('textbox', { name: 'JSON' }).fill('[1,2]');
  const download = button(page, 'Download');
  await expect(download).toBeVisible();
  // From here on time passes only when the test says so.
  await page.clock.pauseAt(Date.now() + 60_000);

  const press = () => (hasTouch ? download.tap() : download.press('Enter'));
  await site.download(press);
  await press();
  await download.press('Space');
  // Held down, a key repeats by itself, sooner or later: how soon is set in the system.
  await page.keyboard.down('Enter');
  await page.clock.runFor(2000);
  for (let more = 0; more < 5; more++) {
    await page.keyboard.down('Enter');
    await page.clock.runFor(90);
  }
  await page.keyboard.up('Enter');

  await page.clock.runFor(2000);
  await site.download(press);
  await button(page, 'One line').click();
  expect(textOf(await site.download(press))).toBe('[1,2]');
});

test('a press that led to a question does not count, and the one that answers it gives the file', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(await pdf('contract.pdf', ['Maria Petrova', 'Maria Petrova']));
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [50, 60], [200, 90], 595);
  await button(page, 'Download PDF').click();
  // By the count of the browser this is the second press in a row. But no file has been handed over yet.
  const saved = await site.download(() => pressAgain(page, button(page, 'Download as it is')));
  expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', 'Maria Petrova']);
});
