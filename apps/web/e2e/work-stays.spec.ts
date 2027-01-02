import { expect, pdf, test, type Locator, type Route } from '@jackofsome/e2e';

/** The colour of a signature unless another one is chosen. */
const BLUE = '#1c3296';

const contract = await pdf('contract.pdf', ['One', 'Two', 'Three', 'Four', 'Five']);
const locked = await pdf('locked.pdf', ['Locked'], { password: 'secret' });

/** How many times the work is not on the screen while something happens, be it only between two frames. */
async function timesGone(work: Locator, during: () => Promise<unknown>): Promise<number> {
  const seen = await work.evaluateHandle((element) => {
    const seen = { gone: 0 };
    new MutationObserver(() => void (element.checkVisibility() || seen.gone++)).observe(document, { subtree: true, childList: true, attributes: true });
    return seen;
  });
  await during();
  return seen.evaluate(({ gone }) => gone);
}

/** Opens something over the work, which has to stay on the screen, and in its place there. */
async function expectToStay(work: Locator, open: () => Promise<unknown>): Promise<void> {
  await work.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const before = await work.boundingBox();
  expect(await timesGone(work, open), 'How many times the work was gone').toBe(0);
  expect(await work.boundingBox(), 'The place of the work on the screen').toEqual(before);
}

test('the signature dialog opens over the page that is being signed', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(contract);
  const third = page.getByRole('region', { name: / 3$/ });
  const sign = page.getByRole('button', { name: /^(Signature|Unterschrift)$/ });
  const dialog = page.getByRole('dialog');
  await expectToStay(third, async () => {
    await sign.press('Enter');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
  await expect(sign).toBeFocused();

  // Each language has texts of its own, and the dialog has not been open in this one yet.
  await site.chooseLanguage('de');
  await expectToStay(third, async () => {
    await sign.press('Enter');
    await site.drag(dialog.locator('canvas'), [40, 120], [240, 60]);
    await dialog.getByRole('button', { name: 'Unterschrift einfügen' }).focus();
    await page.keyboard.down('Enter');
    await expect(dialog).toBeHidden();
    // Held a little longer, it does not press the button that has the focus now, or there would be a second signature.
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
  });
  await expect(page.locator('[data-item]')).toHaveCount(1);
  const saved = await site.download(page.getByRole('button', { name: 'PDF herunterladen' }));
  expect((await looks.pdf(saved, { page: 3 })).find(BLUE, 40)).not.toBeNull();
});

test('a locked file asks for its password over the pages that are there', async ({ page, site }) => {
  await site.open('/pdf-pages');
  await site.drop(await pdf('long.pdf', Array.from({ length: 24 }, (_, index) => `${index + 1}`)));
  const tiles = page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / });
  await expect(tiles).toHaveCount(24);
  const dialog = page.getByRole('dialog', { name: 'This file is password protected' });
  // Asked for only now, the texts of the dialog might not come any more.
  await page.route('**/assets/en-*.js', (route) => route.abort());
  await expectToStay(tiles.nth(19), async () => {
    await site.pick(locked, page.getByRole('button', { name: 'Add files' }));
    await expect(dialog).toBeVisible();
  });
  await dialog.getByLabel('Password', { exact: true }).fill('secret');
  await dialog.getByRole('button', { name: 'Open' }).click();
  await expect(tiles).toHaveCount(25);
});

test('that the browser withholds a picture is said beside the pages, not in place of them', async ({ page, site }) => {
  await site.open('/pdf-redact');
  await site.drop(contract);
  const first = page.getByRole('region', { name: 'Page 1' });
  await site.drag(first, [40, 40], [240, 120]);
  // As Firefox does where it is strict: until the person allows it, the page reads something else than what it drew.
  await page.evaluate(() => {
    CanvasRenderingContext2D.prototype.getImageData = (_x, _y, width, height) => new ImageData(width, height);
  });
  expect(await timesGone(first, async () => {
    await page.getByRole('button', { name: 'Download PDF' }).click();
    await expect(page.getByRole('alert')).toContainText('This browser does not let the site read back');
  })).toBe(0);
});

test('what is open while a language is on its way stays, even if the rest of that language does not come', async ({ page, site }) => {
  await site.open('/');
  const password = page.getByRole('dialog').getByLabel('Password', { exact: true });
  const notYet = page.getByText('The language has not changed yet.');
  // The texts of the home page are slow, and after them nothing comes any more.
  const slow: Route[] = [];
  await page.route('**/assets/de-*.js', (route) => void slow.push(route));
  site.expectError(/Error: failed, because of|Failed to load|\/assets\//);
  await site.languageMenu.selectOption('de');
  await site.follow('Organize PDF pages');
  await site.drop(contract);
  await site.pick(locked, page.getByRole('button', { name: 'Add files' }));
  await password.fill('secret');
  expect(slow.length).toBeGreaterThan(0);
  await expect(notYet).toBeHidden();
  await page.route('**/assets/de-*.js', (route) => route.abort());
  for (const route of slow) await route.continue();
  await expect(notYet).toBeVisible();
  await expect(password).toHaveValue('secret');
  await expect(password).toBeFocused();
  await expect(page.getByRole('listitem')).toHaveCount(5);
});
