import { expect, holdFiles, pdf, readPdf, test, type Page } from '@jackofsome/e2e';

const SLOW = 'Part of the site has not loaded yet. The connection may be slow. The page goes on by itself as soon as the rest is here.';
const said = (page: Page) => page.getByRole('alert');
const sheet = (page: Page) => page.getByRole('region', { name: 'Page 1' });

for (const [part, files, text, busy] of [
  ['what writes the file', /\/assets\/export-/, 'Maria', 'Preparing…'],
  ['a font', /\/assets\/NotoSansArabic/, 'سلام', 'Loading font…'],
] as const) {
  test(`whoever downloads the file is told when ${part} is long in coming, and has the file as soon as it is here`, async ({ page, site }) => {
    await page.clock.install();
    const coming = await holdFiles(page, files);
    await site.open('/pdf-sign');
    await site.drop(await pdf('contract.pdf', ['Contract']));
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await site.clickAt(sheet(page).locator('[data-tool]'), [120, 300], 595);
    await page.keyboard.type(text);
    // It is fetched ahead, and as long as nobody waits for it nobody has to know.
    await expect.poll(() => coming.asked).toHaveLength(1);
    await page.clock.runFor(10_000);
    await expect(said(page)).toHaveCount(0);

    await page.getByRole('button', { name: 'Download PDF' }).click();
    await expect(page.getByText(busy, { exact: true })).toBeVisible();
    await page.clock.runFor(10_000);
    await expect(said(page)).toHaveText(SLOW);

    const saved = await site.download(async () => coming.letGo());
    expect((await readPdf(saved)).pages).toHaveLength(1);
    await expect(said(page)).toHaveCount(0);
  });
}

test('whoever places a typed signature is told when its font is long in coming, and has it on the page as soon as it is here', async ({ page, site }) => {
  await page.clock.install();
  const font = await holdFiles(page, /\/assets\/MarckScript/);
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Signature', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('tab', { name: 'Type' }).click();
  await dialog.getByLabel('Name', { exact: true }).fill('Maria');
  await dialog.getByRole('button', { name: 'Place signature' }).click();
  await expect(said(page)).toHaveCount(0);
  await page.clock.runFor(10_000);
  await expect(dialog.getByRole('alert')).toHaveText(SLOW);

  font.letGo();
  await expect(dialog).toBeHidden();
  await expect(sheet(page).getByRole('application', { name: 'Signature', exact: true })).toBeVisible();
});
