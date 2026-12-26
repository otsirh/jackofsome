import { expect, pdf, test, type Page } from '@jackofsome/e2e';

const statement = await pdf('statement.pdf', ['Statement'], { password: 'secret' });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'This file is password protected' });
const field = (page: Page) => page.getByLabel('Password', { exact: true });
// The tool notes each question for a password in the console.
const QUESTION = /Error: (wrong-)?password/;

test('the password of a file does not look like that of an account', async ({ page, site }) => {
  site.expectError(QUESTION);
  await site.open('/pdf-sign');
  await site.drop(statement);
  // By this word Chromium knows a secret that is not the password of an account.
  await expect(field(page)).toHaveAttribute('id', /verification/);
  // With another name Safari takes the Greek field for a code that comes in a message.
  await expect(field(page)).toHaveAttribute('name', 'password');
  // What Firefox has kept it fills in by itself only where a form leads to the site.
  await expect(dialog(page).locator('form')).toHaveAttribute('action', 'about:blank');
});

test('the password of a file is never sent as a login is, and is gone before its field', async ({ page, site }) => {
  site.expectError(QUESTION);
  await site.open('/pdf-sign');
  // Firefox asks whether to keep the password as soon as a form is sent, also if the page stops that at once, and when
  // a field goes away with something in it.
  const seen = await page.evaluateHandle(() => {
    const seen = { sent: 0, left: [] as string[] };
    addEventListener('submit', () => seen.sent++, true);
    new MutationObserver((changes) => {
      for (const node of changes.flatMap(({ removedNodes }) => [...removedNodes])) {
        if (node instanceof Element) for (const input of node.querySelectorAll<HTMLInputElement>('input[name=password]')) seen.left.push(input.value);
      }
    }).observe(document.body, { childList: true, subtree: true });
    return seen;
  });

  await site.drop(statement);
  await field(page).pressSequentially('given up');
  await field(page).press('Escape');
  await expect(dialog(page)).toBeHidden();

  await site.drop(statement);
  await field(page).pressSequentially('wrong');
  await field(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Wrong password. Try again.');
  await page.getByText('Show password').click();
  await field(page).fill('wrong, and seen');
  await page.getByRole('button', { name: 'Open' }).click();
  // In the field that has come in place of this one.
  await expect.poll(async () => (await seen.jsonValue()).left.length).toBe(3);
  await expect(field(page)).toHaveValue('wrong, and seen');
  await field(page).fill('secret');
  await field(page).press('Enter');
  await expect(page.getByRole('region', { name: 'Page 1' })).toBeVisible();
  expect(await seen.jsonValue()).toEqual({ sent: 0, left: ['', '', '', ''] });
});

test('a program that sends the password by itself opens the file, and does not lead away from the site', async ({ page, site }) => {
  site.expectError(QUESTION);
  await site.open('/pdf-sign');
  await site.drop(statement);
  await field(page).fill('secret');
  // Some password managers do this instead of a press of the button.
  await dialog(page).locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit());
  await expect(page.getByRole('region', { name: 'Page 1' })).toBeVisible();
});
