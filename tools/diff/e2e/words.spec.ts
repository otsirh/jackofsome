import { expect, test } from '@jackofsome/e2e';

// What stands before a word, the word, what it was changed to, and what stands after it. All the pairs but the last begin
// or end alike, so marks on single letters would look different. Every browser has a dictionary of its own; about these
// words they all agree.
const LINES = [
  ['我们', '明天', '后天', '在北京开会'],
  ['駅で', '電話', '電車', 'を待っています'],
  ['ฉันชอบกิน', 'มะม่วง', 'มะนาว', 'มาก'],
  ['ຂ້ອຍໄປ', 'ໂຮງຮຽນ', 'ໂຮງແຮມ', 'ທຸກມື້'],
  ['គាត់ចូលចិត្ត', 'កាសែត', 'កាហ្វេ', ''],
  ['အဖေ', 'မန္တလေး', 'မကွေး', 'မှာနေတယ်'],
  ['请提交', 'PDF', 'Word', '文件。'],
] as const;

test('a changed word is found in languages without spaces between words', async ({ page, site }) => {
  await site.open('/diff');
  await page.getByRole('textbox', { name: 'Old version' }).fill(LINES.map(([start, old, , rest]) => start + old + rest).join('\n'));
  await page.getByRole('textbox', { name: 'New version' }).fill(LINES.map(([start, , changed, rest]) => start + changed + rest).join('\n'));
  await expect(page.getByRole('status')).toHaveText('7 lines changed');
  await expect(page.locator('del')).toHaveText(LINES.map(([, old]) => old));
  await expect(page.locator('ins')).toHaveText(LINES.map(([, , changed]) => changed));
});
