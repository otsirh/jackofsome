import { expect, test, textFile } from '@jackofsome/e2e';

test('of two long texts with the same lines in another order the page says that they are too different', async ({ page, site }) => {
  // To find out which of them stand in the same order would take many times the two seconds that there are.
  const lines = Array.from({ length: 30_000 }, (_, index) => `Line ${index}`);
  const shuffled = lines.map((_, index) => lines[(index * 7919) % lines.length]);
  await site.open('/diff');
  await site.drop([textFile('v1.txt', lines.join('\n')), textFile('v2.txt', shuffled.join('\n'))], page.getByRole('textbox').first());
  await expect(page.getByRole('status')).toHaveText('The texts are too large and too different to compare here. Try a smaller part of them.');
});
