import { expect, pdf, png, test, type Page, type Site } from '@jackofsome/e2e';

/** The colour of a signature unless another one is chosen. */
const BLUE = '#1c3296';

const contract = () => pdf('contract.pdf', ['Contract', 'Terms', 'Prices']);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Your signature' });
const remember = (page: Page) => dialog(page).getByRole('checkbox', { name: 'Remember my signature' });
const signatures = (page: Page) => page.getByRole('application', { name: 'Signature', exact: true });

/** Draws a line in the dialog, and presses the button that places it. */
async function makeSignature(page: Page, site: Site): Promise<void> {
  await site.drag(dialog(page).locator('canvas'), [40, 120], [240, 60]);
  await button(page, 'Place signature').click();
}

test('a damaged signature from an earlier visit is not used, and a new one takes its place', async ({ page, site, looks }) => {
  const whole = `data:image/png;base64,${Buffer.from(png('signature.png', 300, 100, BLUE).bytes).toString('base64')}`;
  // Only half of it got into the storage.
  const kept = JSON.stringify({ src: whole.slice(0, whole.length / 2), width: 300, height: 100 });
  await site.open('/pdf-sign', { storage: { 'jackofsome:pdf-sign:signature': kept } });
  await site.drop(await contract());
  await button(page, 'Signature').click();
  await expect(dialog(page).getByRole('alert')).toHaveText('The signature saved in this browser is damaged. Make a new one.');
  // The person wanted one to be remembered, and that still holds.
  await expect(remember(page)).toBeChecked();
  await makeSignature(page, site);
  const saved = await site.download(button(page, 'Download PDF'));
  expect((await looks.pdf(saved)).find(BLUE, 40)).not.toBeNull();

  // On the next visit the new one is there without a question.
  await site.open('/pdf-sign');
  await site.drop(await contract());
  await button(page, 'Signature').click();
  await expect(signatures(page)).toHaveCount(1);
  await expect(dialog(page)).toBeHidden();
});

test('a signature that the browser has no room for is placed all the same', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await page.evaluate(() => {
    // How much there is room for differs from one browser to the next. In the end not a single letter fits.
    for (let size = 2 ** 22, count = 0; size >= 1;) {
      try {
        localStorage.setItem(`filler ${count}`, 'x'.repeat(size));
        count++;
      } catch {
        size /= 2;
      }
    }
  });
  await site.drop(await contract());
  await button(page, 'Signature').click();
  await remember(page).check();
  await makeSignature(page, site);
  await expect(dialog(page).getByRole('alert')).toContainText('could not be saved in this browser');
  await expect(remember(page)).not.toBeChecked();
  await expect(signatures(page)).toHaveCount(0);
  await button(page, 'Place signature').click();
  await expect(signatures(page)).toHaveCount(1);
  await expect(dialog(page)).toBeHidden();
});

test('a signature that cannot be written is named, and a new one takes its place', async ({ page, site, looks }) => {
  // This is what a browser gives when it cannot make a picture of a canvas, as when it runs out of memory. Here it happens once.
  await page.addInitScript(() => {
    const { toDataURL } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.toDataURL = () => {
      HTMLCanvasElement.prototype.toDataURL = toDataURL;
      return 'data:,';
    };
  });
  site.expectError(/A picture cannot be written/);
  await site.open('/pdf-sign');
  await site.drop(await contract());
  await button(page, 'Signature').click();
  await makeSignature(page, site);
  // The toolbar comes along down the page. The message stands above all of the pages, so it has to be shown.
  await page.getByRole('region', { name: 'Page 3', exact: true }).scrollIntoViewIfNeeded();
  await button(page, 'Download PDF').click();
  const problem = page.getByRole('alert');
  await expect(problem).toContainText('because of the signature on page 1');
  await expect(problem).toBeInViewport();

  await signatures(page).click();
  await button(page, 'Delete').click();
  // Not the same one once more: that could not be written either.
  await button(page, 'Signature').click();
  await makeSignature(page, site);
  const saved = await site.download(button(page, 'Download PDF'));
  expect((await looks.pdf(saved)).find(BLUE, 40)).not.toBeNull();
});
