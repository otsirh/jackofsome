import { expect, pdf, test, type Page } from '@jackofsome/e2e';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('leaving asks about a filled form whose only mark was taken back after the download, and not about the one in the file', async ({ page, site }) => {
  await site.open('/pdf-sign');
  await site.drop(await pdf('form.pdf', [{
    text: 'Form',
    draw: (sheet, { doc }) => doc.getForm().createCheckBox('agreed').addToPage(sheet, { x: 100, y: 642, width: 14, height: 14 }),
  }]));
  await page.getByRole('checkbox', { name: 'agreed' }).press('Space');
  await button(page, 'Check').click();
  await site.clickAt(page.getByRole('region', { name: 'Page 1', exact: true }), [200, 300]);
  await site.download(button(page, 'Download PDF'));

  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.message());
    return dialog.dismiss();
  });
  const leave = () => page.getByRole('link', { name: 'jackofsome' }).click();
  await button(page, 'Undo').click();
  await leave();
  await expect.poll(() => asked).toEqual(['You have changes you have not downloaded. Discard them?']);

  await button(page, 'Redo').click();
  await leave();
  await expect(page).toHaveURL('/');
  expect(asked).toHaveLength(1);
});
