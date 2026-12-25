import { expect, png, test, textFile, textOf, type TestFile } from '@jackofsome/e2e';

const file = textFile('data.json', '{"city":"Варна"}');
const other = textFile('other.json', '{"city":"Русе"}');
const noText: TestFile = { name: 'data.bin', bytes: Uint8Array.of(0, 1, 2) };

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

test('what comes last stays in the box, be it a file or something typed', async ({ page, site }) => {
  await site.open('/json');
  const input = page.getByRole('textbox', { name: 'JSON' });
  const late = [await site.holdNextFile()];
  await site.drop(noText, input);
  late.push(await site.holdNextFile());
  await site.drop(file, input);
  await site.drop(other, input);
  await expect(input).toHaveValue(textOf(other));
  for (const letGo of late) await letGo();
  await expect(input).toHaveValue(textOf(other));
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.getByRole('button', { name: 'Clear' }).click();
  const letGo = await site.holdNextFile();
  await site.drop(file, input);
  await input.fill('{"typed":true}');
  await letGo();
  await expect(input).toHaveValue('{"typed":true}');
});
