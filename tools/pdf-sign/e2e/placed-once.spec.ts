import { expect, pdf, png, test, type Page, type Site } from '@jackofsome/e2e';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Your signature' });
const name = (page: Page) => dialog(page).getByRole('textbox', { name: 'Name' });
const signatures = (page: Page) => page.getByRole('application', { name: 'Signature', exact: true });

/** Types a name into the dialog, on a connection so slow that its letters are not here yet. What this returns brings them. */
async function typeName(page: Page, site: Site): Promise<() => Promise<void>> {
  let arrive = () => {};
  const isHere = new Promise<void>((resolve) => (arrive = resolve));
  await page.route(/MarckScript/, async (route) => {
    await isHere;
    await route.continue();
  });
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await button(page, 'Signature').click();
  await dialog(page).getByRole('tab', { name: 'Type' }).click();
  await name(page).fill('Maria Petrova');
  return async () => {
    arrive();
    await page.evaluate(async () => {
      await Promise.all(Array.from(document.fonts, (font) => font.family.includes('Marck') && font.loaded));
      await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
    });
  };
}

test('a double click while the letters are on their way places one signature', async ({ page, site }) => {
  const bringLetters = await typeName(page, site);
  await button(page, 'Place signature').dblclick();
  await bringLetters();
  await expect(dialog(page)).toBeHidden();
  await expect(signatures(page)).toHaveCount(1);
});

test('the button says that it waits for the letters, and a name that is changed meanwhile waits for another press', async ({ page, site }) => {
  const bringLetters = await typeName(page, site);
  await button(page, 'Place signature').click();
  await expect(page.getByText('Loading font…', { exact: true })).toBeDisabled();

  await name(page).fill('Maria Petrova-Ivanova');
  await expect(button(page, 'Place signature')).toBeEnabled();
  await bringLetters();
  await expect(signatures(page)).toHaveCount(0);

  await button(page, 'Place signature').click();
  await expect(dialog(page)).toBeHidden();
  await expect(signatures(page)).toHaveCount(1);
});

/** With no fresh press in between, as a finger that rests on the key does it. */
async function holdEnter(page: Page): Promise<void> {
  for (let time = 0; time < 5; time++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
}

test('a remembered signature is placed once for each press, however long the key is held', async ({ page, site }) => {
  const picture = Buffer.from(png('signature.png', 300, 100, '#1c3296').bytes).toString('base64');
  const kept = JSON.stringify({ src: `data:image/png;base64,${picture}`, width: 300, height: 100 });
  await site.open('/pdf-sign', { storage: { 'jackofsome:pdf-sign:signature': kept } });
  await site.drop(await pdf('contract.pdf', ['Contract']));
  // After a click the focus stays on the button. Safari does not put it there by itself.
  await button(page, 'Signature').click();
  await button(page, 'Signature').focus();
  await expect(signatures(page)).toHaveCount(1);

  await holdEnter(page);
  await expect(signatures(page)).toHaveCount(2);
});

test('a signature that cannot be kept is placed only by the next press, however long the key is held', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('There is no room', 'QuotaExceededError');
    };
  });
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await button(page, 'Signature').click();
  await site.drag(dialog(page).locator('canvas'), [40, 120], [240, 60]);
  await dialog(page).getByRole('checkbox', { name: 'Remember my signature' }).check();
  await button(page, 'Place signature').focus();
  await holdEnter(page);
  await expect(dialog(page).getByRole('alert')).toContainText('could not be saved in this browser');
  await expect(signatures(page)).toHaveCount(0);

  await page.keyboard.press('Enter');
  await expect(signatures(page)).toHaveCount(1);
});
