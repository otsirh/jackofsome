import { expect, heic, HEIC_DECODER, holdFiles, loseFiles, pdf, test, withoutHeic, type Page } from '@jackofsome/e2e';

const SLOW = 'Part of the site has not loaded yet. The connection may be slow. The page goes on by itself as soon as the rest is here.';
const FAILED = 'Part of the site did not load. Check the connection and try again.';

/** Only one at a time: with a second one a test fails that asks what is said here. */
const said = (page: Page) => page.getByRole('alert');
const chooseResize = (page: Page) => page.getByRole('link', { name: 'Resize and convert images' }).click();

test('a tool that is long in coming says so after ten seconds, and is there as soon as it has come', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/');
  const tool = await holdFiles(page, /\/assets\/ResizeTool-/);
  await page.clock.pauseAt('2100-01-01');
  await chooseResize(page);
  await expect(page.getByText('Loading…')).toBeVisible();
  // A script and a style.
  await expect.poll(() => tool.asked).toHaveLength(2);
  await page.clock.runFor(9900);
  await expect(said(page)).toHaveCount(0);
  await page.clock.runFor(100);
  await expect(said(page)).toHaveText(SLOW);

  // There is no end to the wait, and nobody begins it anew.
  await page.clock.runFor('05:00');
  await expect(said(page)).toHaveText(SLOW);
  expect(tool.asked).toHaveLength(2);
  tool.letGo();
  await page.clock.resume();
  await expect(page.locator('.dropzone')).toBeVisible();
  await expect(said(page)).toHaveCount(0);
});

test('the time that a computer sleeps meanwhile does not count', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/');
  const tool = await holdFiles(page, /\/assets\/ResizeTool-/);
  await page.clock.pauseAt('2100-01-01');
  await chooseResize(page);
  await expect(page.getByText('Loading…')).toBeVisible();
  await expect.poll(() => tool.asked).toHaveLength(2);
  await page.clock.runFor(5000);
  await page.clock.fastForward('08:00:00');
  // The night counts as one second.
  await page.clock.runFor(3900);
  await expect(said(page)).toHaveCount(0);
  await page.clock.runFor(100);
  await expect(said(page)).toHaveText(SLOW);
});

test('a language that is long in coming says so, and until it is here the page stays in the one before', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/json');
  const typed = page.getByRole('textbox');
  await typed.fill('{"kept": 1}');
  const texts = await holdFiles(page, /\/assets\/de-/);
  await page.clock.pauseAt('2100-01-01');
  await site.languageMenu.selectOption('de');
  await page.clock.runFor(9900);
  await expect(said(page)).toHaveCount(0);
  await page.clock.runFor(100);
  await expect(said(page)).toHaveText(`The language has not changed yet. ${SLOW}`);
  await expect(page.getByText('Valid JSON')).toBeVisible();

  texts.letGo();
  await page.clock.resume();
  await expect(page.getByText('Gültiges JSON')).toBeVisible();
  await expect(said(page)).toHaveCount(0);
  await expect(typed).toHaveValue('{"kept": 1}');
});

test('what was tried again and is long in coming says so too, in place of what was said before', async ({ page, site }) => {
  // The site writes down why something did not come, and each browser adds to it in its own words.
  site.expectError(/Error: failed, because of|Failed to load|\/assets\//);
  await page.clock.install();
  const letThrough = await loseFiles(page, /\/assets\/ResizeTool-.*\.js$/, 'no answer');
  await site.open('/resize');
  await expect(said(page)).toHaveText(FAILED);
  letThrough();
  const tool = await holdFiles(page, /\/assets\/ResizeTool-.*\.js$/);
  await page.clock.pauseAt('2100-01-01');
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.clock.runFor(9900);
  await expect(said(page)).toHaveText(FAILED);
  await page.clock.runFor(100);
  await expect(said(page)).toHaveText(SLOW);
  await expect(page.getByRole('button')).toHaveCount(0);

  tool.letGo();
  await page.clock.resume();
  await expect(page.locator('.dropzone')).toBeVisible();
  await expect(said(page)).toHaveCount(0);
});

for (const tool of ['pdf-sign', 'pdf-redact', 'pdf-pages', 'pdf-compress']) {
  test(`a file that is given to ${tool} waits for a worker that is long in coming, and says so`, async ({ page, site }) => {
    await page.clock.install();
    const worker = await holdFiles(page, /\/assets\/pdf\.worker/);
    await site.open(`/${tool}`);
    await site.drop(await pdf('contract.pdf', ['Contract']));
    await expect(page.getByText('Opening…')).toBeVisible();
    await page.clock.runFor(10_000);
    await expect(said(page)).toHaveText(SLOW);
    await page.clock.runFor(60_000);
    worker.letGo();
    await expect(page.getByText('Opening…')).toHaveCount(0);
    await expect(page.locator('.dropzone')).toHaveCount(0);
    await expect(said(page)).toHaveCount(0);
  });
}

test('a HEIC photo waits for a decoder that is long in coming, and says so', async ({ page, site }) => {
  await withoutHeic(page);
  await page.clock.install();
  await site.open('/annotate');
  const decoder = await holdFiles(page, HEIC_DECODER);
  await site.drop(heic('IMG_0001.heic', 320, 240));
  await expect(page.getByText('Opening…')).toBeVisible();
  await page.clock.runFor(10_000);
  await expect(said(page)).toHaveText(SLOW);
  await page.clock.runFor(60_000);
  decoder.letGo();
  await expect(page.getByRole('img', { name: 'Image with annotations' })).toBeVisible();
  await expect(said(page)).toHaveCount(0);
});

test('everyone can use what is said of a tool that is long in coming', { tag: '@accessibility' }, async ({ page, site }) => {
  await page.clock.install();
  await site.open('/');
  await holdFiles(page, /\/assets\/ResizeTool-/);
  await chooseResize(page);
  await page.clock.runFor(10_000);
  await expect(said(page)).toHaveText(SLOW);
  await site.expectAccessible();
});
