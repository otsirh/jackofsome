import { expect, test, textFile, type Page } from '@jackofsome/e2e';

const older = (page: Page) => page.getByRole('textbox', { name: 'Old version' });
const newer = (page: Page) => page.getByRole('textbox', { name: 'New version' });
const verdict = (page: Page) => page.getByRole('status');

test('what is dragged into the other box is there, and nothing of the two texts is lost, nor how their lines end', async ({ page, site }) => {
  await site.open('/diff');
  await site.drop(textFile('v1.txt', 'Rent: 500\r\nPaid\r\nPaid\r\n'), older(page));
  await site.drop(textFile('v2.txt', 'Rent: 500\r\n'), newer(page));
  await expect(verdict(page)).toHaveText('2 removed');
  await site.dragText(older(page), 'Paid\n', newer(page), 1);
  for (const box of [older(page), newer(page)]) await expect(box).toHaveValue('Rent: 500\nPaid\n');
  await expect(verdict(page)).toHaveText('The texts are exactly the same.');
});

test('a whole text that is dragged into the empty box has the line ends that it had', async ({ page, site }) => {
  const lease = textFile('lease.txt', 'Rent: 500\r\nTerm: one year\r\n');
  await site.open('/diff');
  await site.drop(lease, older(page));
  await expect(older(page)).not.toHaveValue('');
  await site.dragText(older(page), 'Rent: 500\nTerm: one year\n', newer(page));
  await expect(newer(page)).toHaveValue('Rent: 500\nTerm: one year\n');
  await expect(older(page)).toHaveValue('');
  await site.drop(lease, older(page));
  await expect(verdict(page)).toHaveText('The texts are exactly the same.');
});

test('a line that is dragged elsewhere in its text leaves the others as they are, however they end', async ({ page, site }) => {
  await site.open('/diff');
  await site.drop(textFile('v1.txt', 'Rent\r\nTerm\nDeposit\rPaid\r\n'), older(page));
  await site.drop(textFile('v2.txt', 'Term\r\nRent\r\nDeposit\rPaid\r\n'), newer(page));
  await expect(verdict(page)).toHaveText('1 added, 1 removed');
  await site.dragText(older(page), 'Term\n', older(page));
  await expect(older(page)).toHaveValue('Term\nRent\nDeposit\nPaid\n');
  await expect(verdict(page)).toHaveText('The texts are exactly the same.');
});

test('what is dragged elsewhere in its text is there, also if it was all of a line', async ({ page, site }) => {
  await site.open('/diff');
  await older(page).fill('Rent\nTerm\n');
  await site.dragText(older(page), 'Rent', older(page), 1);
  // Only Firefox leaves the empty line.
  await expect(older(page)).toHaveValue(/^\n?RentTerm\n$/);
});

test('Undo puts a text that was dragged into the other box back where it was, and Redo takes it over again', async ({ page, site }) => {
  await site.open('/diff');
  await site.drop(textFile('v1.txt', 'Rent\r\nPaid\r\nTerm\r\n'), older(page));
  await site.drop(textFile('v2.txt', 'Rent\r\nTerm\r\n'), newer(page));
  await expect(verdict(page)).toHaveText('1 removed');
  await site.dragText(older(page), 'Paid\n', newer(page), 1);
  await expect(verdict(page)).toHaveText('1 added');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(older(page)).toHaveValue('Rent\nPaid\nTerm\n');
  await expect(newer(page)).toHaveValue('Rent\nTerm\n');
  await expect(verdict(page)).toHaveText('1 removed');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(older(page)).toHaveValue('Rent\nTerm\n');
  await expect(newer(page)).toHaveValue('Rent\nPaid\nTerm\n');
  await expect(verdict(page)).toHaveText('1 added');
});

test('closing the tab asks about what somebody has typed, also after it was dragged into the other box', async ({ page, site }) => {
  await site.open('/diff');
  await older(page).fill('Written by hand');
  await site.dragText(older(page), 'Written by hand', newer(page));
  await expect(older(page)).toHaveValue('');
  await expect(newer(page)).toHaveValue('Written by hand');
  expect(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true);
});
