import { expect, test, textFile, textOf, type Page } from '@jackofsome/e2e';

const first = textFile('rent v1.txt', 'Rent: 500\n');
const second = textFile('rent v2.txt', 'Rent: 550\n');

const older = (page: Page) => page.getByRole('textbox', { name: 'Old version' });
const newer = (page: Page) => page.getByRole('textbox', { name: 'New version' });

test('two versions dropped together on the home page are compared, the older one on the left', async ({ page, site }) => {
  await site.open('/');
  await site.drop([textFile('rent v2.yaml', 'rent: 550\n'), textFile('rent v1.yaml', 'rent: 500\n')]);
  await expect(page).toHaveTitle('Compare texts · jackofsome');
  await expect(page.getByRole('textbox', { name: 'Old version' })).toHaveValue('rent: 500\n');
  await expect(page.getByRole('textbox', { name: 'New version' })).toHaveValue('rent: 550\n');
  await expect(page.getByRole('status')).toHaveText('1 line changed');
});

test('a file that is given while another one is still on its way goes into the other box', async ({ page, site }) => {
  const fromHome = async () => {
    await site.follow('jackofsome');
    await site.drop(second);
  };
  for (const [how, give] of [
    ['from the home page', fromHome],
    ['dropped beside the boxes', () => site.drop(second, page.getByRole('banner'))],
    ['pasted', () => site.paste(second)],
  ] as const) {
    await site.open('/diff');
    const letCome = await site.holdFile(first.name);
    await site.drop(first, older(page));
    await give();
    await expect(newer(page), how).toHaveValue(textOf(second));
    await letCome();
    await expect(older(page), how).toHaveValue(textOf(first));
    await expect(newer(page), how).toHaveValue(textOf(second));
  }
});

test('a file takes the place of another one that has not come yet if it is dropped on its box, or if there is no other', async ({ page, site }) => {
  await site.open('/diff');
  const letCome = await site.holdFile(first.name);
  await site.drop(first, newer(page));
  await site.drop(second, newer(page));
  await expect(newer(page)).toHaveValue(textOf(second));
  await expect(older(page)).toHaveValue('');

  // A text gives way to none while the other box has nothing in it yet.
  await older(page).fill('Written by hand');
  await page.getByRole('button', { name: 'Clear' }).last().click();
  await site.drop(first, newer(page));
  await site.follow('jackofsome');
  await site.drop(second);
  await expect(newer(page)).toHaveValue(textOf(second));
  await letCome();
  await expect(newer(page)).toHaveValue(textOf(second));
  await expect(older(page)).toHaveValue('Written by hand');
});
