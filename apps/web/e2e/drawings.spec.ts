import { expect, test, textFile } from '@jackofsome/e2e';

const logo = textFile('logo.svg', `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="20" height="10" fill="#208040"/></svg>`);

test('a drawing goes where pictures go, although it is written as text', async ({ page, site }) => {
  await site.open('/');
  await site.drop(logo);
  const answer = page.getByRole('alert');
  await expect(answer).toContainText('What should we do with logo.svg?');
  await expect(answer.getByRole('button')).toHaveText(['Mark up an image', 'Resize and convert images']);
  await answer.getByRole('button', { name: 'Mark up an image' }).click();
  await expect(page.getByRole('img', { name: 'Image with annotations' })).toBeVisible();
});
