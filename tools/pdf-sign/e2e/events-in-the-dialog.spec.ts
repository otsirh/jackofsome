import { expect, pdf, test, type Page, type Site } from '@jackofsome/e2e';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Your signature' });

/** Opens a contract, puts a check mark on it, and opens the dialog for the signature over it. */
async function openDialog(page: Page, site: Site): Promise<void> {
  await site.open('/pdf-sign');
  await site.drop(await pdf('contract.pdf', ['Contract']));
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await site.clickAt(page.getByRole('region', { name: 'Page 1' }), [200, 300]);
  await page.getByRole('button', { name: 'Signature' }).click();
}

/**
 * Opens the picker of the system and closes it without a choice. Only Chromium lets a test do that. In the others the
 * field is made to say what it says then.
 */
async function openPickerAndCancel(page: Page): Promise<void> {
  const field = dialog(page).locator('input[type=file]');
  const heard = await field.evaluateHandle((input) => {
    const heard = { cancel: 0 };
    input.addEventListener('cancel', () => heard.cancel++);
    return heard;
  });
  if (page.context().browser()!.browserType().name() === 'chromium') {
    const browser = await page.context().newCDPSession(page);
    await browser.send('Page.setInterceptFileChooserDialog', { enabled: true, cancel: true });
    await dialog(page).getByText('Choose a photo').click();
  } else {
    await field.dispatchEvent('cancel', { cancelable: false });
  }
  await expect.poll(() => heard.evaluate(({ cancel }) => cancel), 'How often the field said that nothing was chosen').toBe(1);
}

test('a picker closed without a photo leaves the dialog open, with the name typed in it', async ({ page, site }, { project }) => {
  test.skip(project.name === 'chrome109', 'It does not tell a page that nothing was chosen');
  await openDialog(page, site);
  await dialog(page).getByRole('tab', { name: 'Type' }).click();
  const name = dialog(page).getByRole('textbox', { name: 'Name' });
  await name.fill('Мария Петрова');
  await dialog(page).getByRole('tab', { name: 'Photo' }).click();
  await openPickerAndCancel(page);
  await dialog(page).getByRole('tab', { name: 'Type' }).click();
  await expect(name).toHaveValue('Мария Петрова');

  // Escape is for the dialog itself.
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
});

test('Ctrl+Z after a signature was cleared undoes nothing on the page behind the dialog', async ({ page, site }) => {
  await openDialog(page, site);
  await site.drag(dialog(page).locator('canvas'), [40, 120], [240, 60]);
  // There is nothing more to clear then, and a button that is switched off cannot keep the focus. It is pressed with the
  // keyboard, because Safari does not give the focus to a button that is clicked.
  const clear = dialog(page).getByRole('button', { name: 'Clear' });
  await clear.press('Space');
  await expect(clear).not.toBeFocused();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('application', { name: 'Check' })).toHaveCount(1);
});
