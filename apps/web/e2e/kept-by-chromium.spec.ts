import { existsSync } from 'node:fs';
import { expect, pdf, test as base, type Page } from '@jackofsome/e2e';

/**
 * In the whole Chromium, as people have it, and with a new profile. The small one of the other tests keeps neither
 * passwords nor addresses, and in a private window, which is what they get, the whole one does not do so either.
 */
const test = base.extend({
  context: async ({ playwright, baseURL, locale }, use) => {
    const context = await playwright.chromium.launchPersistentContext('', { channel: 'chromium', baseURL, locale });
    await use(context);
    await context.close();
  },
});
test.skip(({ browserName }) => browserName !== 'chromium', 'No other browser says what it makes of a form');
test.skip(({ playwright }) => !existsSync(playwright.chromium.executablePath()), 'Only the small Chromium is here');
// The pages on which Chromium writes down what it makes of a form. It does so only while they are open.
test.beforeEach(({ site }) => site.expectError(/^Request to another address: GET chrome:/));

/** A page of the site that does nothing against it. Here Chromium has to do what it must not do in the tools. */
const openPlain = async (page: Page, fields: string) => {
  await page.route('**/plain', (route) => route.fulfill({
    contentType: 'text/html', body: `<!doctype html><form id="plain" action="/">${fields}<button>Send</button></form>`,
  }));
  await page.goto('/plain');
};

test('Chromium does not offer to keep the password of a file', async ({ context, page, site }) => {
  const statement = await pdf('statement.pdf', ['Statement'], { password: 'secret' });
  const field = page.getByLabel('Password', { exact: true });
  // The tool notes each question for a password in the console.
  site.expectError(/Error: (wrong-)?password/);
  const log = await context.newPage();
  await log.goto('chrome://password-manager-internals');
  const notes = () => log.locator('body').innerText();

  await site.open('/pdf-sign');
  await site.drop(statement);
  await field.pressSequentially('given up');
  await field.press('Escape');
  await expect(field).toBeHidden();
  await site.drop(statement);
  await field.pressSequentially('wrong');
  await field.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Wrong password. Try again.');
  await page.getByText('Show password').click();
  await field.pressSequentially('secret');
  await field.press('Enter');
  await expect(page.getByRole('region', { name: 'Page 1' })).toBeVisible();

  await openPlain(page, '<input type="password" name="password" autocomplete="off" aria-label="Password">');
  await field.pressSequentially('secret');
  await field.press('Enter');
  const OFFER = 'Decision: ASK the user';
  await expect.poll(notes).toMatch(new RegExp(`Form name: *plain[^]*${OFFER}`));
  const [ofTheFile] = (await notes()).split(/Form name: *plain/);
  expect(ofTheFile!.split(OFFER).length - 1, 'Offers to keep the password of the file').toBe(0);
});

test('Chromium does not take an address out of a contract, to offer to keep it', async ({ context, page, site }) => {
  const ADDRESS = {
    'Full name': 'Peter Murphy', 'Street address': '17 High Street', City: 'Springfield', State: 'NY', 'ZIP code': '10453', Country: 'United States',
  };
  const names = Object.keys(ADDRESS);
  const contract = await pdf('contract.pdf', [{
    text: 'Contract',
    draw: (sheet, { doc }) => names.forEach((name, row) => (
      doc.getForm().createTextField(name).addToPage(sheet, { x: 60, y: 650 - 40 * row, width: 200, height: 20 })
    )),
  }]);
  const fillIn = async () => {
    for (const [name, value] of Object.entries(ADDRESS)) await page.getByRole('textbox', { name, exact: true }).pressSequentially(value);
  };
  const log = await context.newPage();
  await log.goto('chrome://autofill-internals');
  const taken = async () => [...(await log.locator('body').innerText()).matchAll(/Number of imported address profiles: (\d+)/g)].map(([, number]) => number);

  await site.open('/pdf-sign');
  await site.drop(contract);
  await fillIn();
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('link', { name: 'jackofsome' }).click();
  await expect.poll(taken).toEqual(['0']);

  await openPlain(page, names.map((name) => `<input autocomplete="off" aria-label="${name}">`).join(''));
  await fillIn();
  await page.keyboard.press('Enter');
  await expect.poll(taken).toEqual(['0', '1']);
});
