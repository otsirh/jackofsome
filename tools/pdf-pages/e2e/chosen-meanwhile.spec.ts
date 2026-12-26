import { expect, pdf, test } from '@jackofsome/e2e';

test('a file chosen while the first one is being opened comes after it', async ({ page, site }) => {
  await site.open('/pdf-pages');
  const letGo = await site.holdNextFile();
  await site.drop(await pdf('first.pdf', ['First']));
  const pages = page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / });
  await site.pick(await pdf('second.pdf', ['Second']), page.getByRole('button', { name: 'Choose files' }), async () => {
    await letGo();
    await expect(pages).toHaveCount(1);
  });
  await expect(pages).toHaveCount(2);
  await expect(pages.last()).toHaveAccessibleName('Page 2. second.pdf');

  // Like any file that is added later, it is a step that can be taken back.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(pages).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
});
