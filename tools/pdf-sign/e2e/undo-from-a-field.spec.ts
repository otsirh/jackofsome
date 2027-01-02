import { expect, pdf, test } from '@jackofsome/e2e';

test('Ctrl+Z takes back what was done last, wherever the focus is: a tick in the form, or a mark on the page', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{
    text: 'Form',
    draw: (sheet, { doc }) => doc.getForm().createCheckBox('agreed').addToPage(sheet, { x: 100, y: 642, width: 14, height: 14 }),
  }]));
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await site.clickAt(page.getByRole('region', { name: 'Page 1' }), [200, 300]);
  const mark = page.getByRole('application', { name: 'Check' });
  await expect(mark).toHaveCount(1);

  // After a click the focus is on the tick, and in Safari on nothing. The space bar is pressed where it is.
  const agreed = page.getByRole('checkbox', { name: 'agreed' });
  for (const tick of [() => agreed.click(), () => agreed.press('Space')]) {
    await tick();
    await expect(agreed).toBeChecked();
    await page.keyboard.press('Control+z');
    await expect(agreed).not.toBeChecked();
    await expect(mark).toHaveCount(1);
  }

  // This is where the focus is after a language has been chosen.
  await site.languageMenu.focus();
  await page.keyboard.press('Control+z');
  await expect(mark).toHaveCount(0);
});
