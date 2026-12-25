import { expect, pdf, test } from '@jackofsome/e2e';

test('Ctrl+Z takes a mark back when it is pressed in the language menu, and not when it is pressed in the form', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{
    text: 'Form',
    draw: (sheet, { doc }) => doc.getForm().createCheckBox('agreed').addToPage(sheet, { x: 100, y: 642, width: 14, height: 14 }),
  }]));
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await site.clickAt(page.getByRole('region', { name: 'Page 1' }), [200, 300]);
  const mark = page.getByRole('group', { name: 'Check' });
  await expect(mark).toHaveCount(1);

  // The history does not know of the tick, and would take back the mark instead.
  const agreed = page.getByRole('checkbox', { name: 'agreed' });
  await agreed.press('Space');
  await expect(agreed).toBeChecked();
  await page.keyboard.press('Control+z');
  await expect(mark).toHaveCount(1);

  // This is where the focus is after a language has been chosen.
  await site.languageMenu.focus();
  await page.keyboard.press('Control+z');
  await expect(mark).toHaveCount(0);
});
