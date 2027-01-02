import { expect, rawPages, rawPdf, readPdf, test, type LockOptions, type Page } from '@jackofsome/e2e';

/** What two programs make of the password `парола`: one from before Unicode, and one of today. */
const PAROLA = {
  'Windows-1251': { revision: 3, user: Buffer.from('efe0f0eeebe0', 'hex') },
  'UTF-8': { revision: 5, user: 'парола' },
} satisfies Record<string, LockOptions>;

const contract = (lock: LockOptions) => rawPdf('contract.pdf', rawPages(['Contract']), { lock });
const paper = (page: Page) => page.getByRole('region', { name: 'Page 1' });

// The tool notes each question for a password in the console.
const QUESTION = /Error: (wrong-)?password/;

for (const [encoding, lock] of Object.entries(PAROLA)) {
  test(`a file locked with a Cyrillic password in ${encoding} is opened and signed`, async ({ page, site }) => {
    site.expectError(QUESTION);
    await site.open('/pdf-sign');
    await site.drop(contract(lock));
    const password = page.getByLabel('Password', { exact: true });
    await password.fill('грешна');
    await password.press('Enter');
    await expect(page.getByRole('alert')).toHaveText('Wrong password. Try again.');
    await password.fill('парола');
    await password.press('Enter');
    await expect(paper(page)).toBeVisible();
    await expect(page.getByText('The downloaded file will not have a password. Be careful who you send it to.')).toBeVisible();

    await site.clickAt(paper(page), [200, 400], 595);
    await page.keyboard.type('Signed');
    await page.keyboard.press('Escape');
    const saved = await readPdf(await site.download(page.getByRole('button', { name: 'Download PDF' })));
    expect(saved.isLocked).toBe(false);
    expect(saved.pages.map(({ items }) => items.map(({ text }) => text))).toEqual([['Contract', 'Signed']]);
  });
}

test('a mistyped password can be seen and corrected', async ({ page, site }) => {
  site.expectError(QUESTION);
  await site.open('/pdf-sign');
  await site.drop(contract({ revision: 4, user: 'secret' }));
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('secrat');
  await password.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Wrong password. Try again.');
  await expect(password).toHaveValue('secrat');
  await expect(password).toHaveAttribute('type', 'password');

  await page.getByText('Show password').click();
  await expect(password).toHaveJSProperty('type', 'text');
  await expect(password).toBeFocused();
  // All of it is selected, and the arrow leads to its end. From the mouse to the keys a hand needs a moment.
  await site.comeToRest();
  for (const key of ['ArrowRight', 'Backspace', 'Backspace', 'e', 't', 'Enter']) await page.keyboard.press(key);
  await expect(paper(page)).toBeVisible();
});
