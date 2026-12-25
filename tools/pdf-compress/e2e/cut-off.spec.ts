import { expect, grain, jpeg, pdf, test } from '@jackofsome/e2e';

const GREEN = '#30a050';

test('half a photo in a PDF is left as it is, byte for byte, and the whole one beside it gets smaller', async ({ page, site, looks }) => {
  const whole = jpeg('whole.jpg', 480, 480, (x, y) => (x < 240 ? grain(x, y) : GREEN)).bytes;
  // As a scanner leaves it when it stops half-way, or a program that put together a PDF from such a file.
  const other = jpeg('half.jpg', 480, 480, grain).bytes;
  const half = other.subarray(0, other.length / 2);
  const original = await pdf('scans.pdf', [{
    draw: async (sheet, { doc }) => {
      sheet.drawImage(await doc.embedJpg(whole), { x: 50, y: 400, width: 400, height: 400 });
      sheet.drawImage(await doc.embedJpg(half), { x: 50, y: 50, width: 300, height: 300 });
    },
  }]);
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"60","unit":"kb"}' } });
  await site.drop(original);
  await expect(page.getByText('It cannot get down to 60 kB. This is the smallest it can be made. 1 picture in the file is incomplete or damaged, so it was left as it is.')).toBeVisible();

  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(Buffer.from(saved.bytes).indexOf(half)).toBeGreaterThan(0);
  expect(original.bytes.length - saved.bytes.length).toBeGreaterThan(whole.length / 2);
  // The whole one is still whole: the plain side of it reaches down to its lower edge.
  expect((await looks.pdf(saved)).part({ x: 260, y: 50, width: 180, height: 385 })).toLookLike(GREEN, { within: 16 });
});
