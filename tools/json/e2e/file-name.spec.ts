import { expect, test, textFile, textOf, type Page } from '@jackofsome/e2e';

const report = textFile('report.json', '[1, 2, 3]');

const input = (page: Page) => page.getByRole('textbox', { name: 'JSON' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('a file is given back under its own name, until another text is in the box', async ({ page, site }) => {
  const savedAs = async () => (await site.download(button(page, 'Download'))).name;
  await site.open('/json');
  await input(page).fill('[1]');
  expect(await savedAs(), 'a text that was typed').toBe('data.json');

  await site.drop(textFile('rent.txt', '[1, 2]'), input(page));
  await expect(input(page)).toHaveValue('[1, 2]');
  expect(await savedAs(), 'a file that is not called JSON').toBe('rent.json');
  await button(page, 'One line').click();
  await input(page).press('Space');
  expect(await savedAs(), 'the same file after a change, and in one line').toBe('rent.json');

  await site.follow('jackofsome');
  await site.drop(report);
  await expect(input(page)).toHaveValue(textOf(report));
  expect(await savedAs(), 'a file from the home page').toBe('report.json');

  // The clipboard of the computer stays out of this: the page is told of a paste, and then the text is there.
  await site.paste([], { text: '[4]', target: input(page), ignored: true });
  await input(page).fill('[4]');
  expect(await savedAs(), 'a text pasted over all of it').toBe('data.json');

  await site.drop(report, input(page));
  await expect(input(page)).toHaveValue(textOf(report));
  await button(page, 'Clear').click();
  await input(page).fill('[5]');
  expect(await savedAs(), 'a text typed after "Clear"').toBe('data.json');
});
