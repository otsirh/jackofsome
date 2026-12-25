import { expect, test, textFile } from '@jackofsome/e2e';

test('two versions dropped together on the home page are compared, the older one on the left', async ({ page, site }) => {
  await site.open('/');
  await site.drop([textFile('rent v2.yaml', 'rent: 550\n'), textFile('rent v1.yaml', 'rent: 500\n')]);
  await expect(page).toHaveTitle('Compare texts · jackofsome');
  await expect(page.getByRole('textbox', { name: 'Old version' })).toHaveValue('rent: 500\n');
  await expect(page.getByRole('textbox', { name: 'New version' })).toHaveValue('rent: 550\n');
  await expect(page.getByRole('status')).toHaveText('1 line changed');
});
