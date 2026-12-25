import { expect, png, test, textFile, textOf } from '@jackofsome/e2e';

const file = textFile('data.json', '{"city":"Варна"}');
const other = textFile('other.json', '{"city":"Русе"}');

test('a file from anywhere goes into the box while it is empty, and never over a text', async ({ page, site }) => {
  await site.open('/json');
  const input = page.getByRole('textbox', { name: 'JSON' });
  await site.paste(file);
  await expect(input).toHaveValue(textOf(file));

  await site.drop(other, page.getByText('Valid JSON'));
  await site.paste(other, { ignored: true });
  await site.paste(other, { target: input, ignored: true });
  await expect(input).toHaveValue(textOf(file));

  await page.getByRole('button', { name: 'Clear' }).click();
  // Word and Excel put a picture of the text beside it. It is the text that is meant, also when the cursor is nowhere.
  const picture = png('image.png', 10, 10);
  for (const target of [input, page.locator('body')]) await site.paste(picture, { text: '{"a":1}', target, ignored: true });

  await site.drop(other, page.getByText('The formatted JSON will appear here.'));
  await expect(input).toHaveValue(textOf(other));
});
