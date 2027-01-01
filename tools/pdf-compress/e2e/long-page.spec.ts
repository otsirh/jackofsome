import { expect, grain, jpeg, pdf, smallPrint, test } from '@jackofsome/e2e';

/** A chat that a phone has saved as one page. The photos in it are what takes the room. */
const [WIDTH, HEIGHT] = [720, 4500];
const print = smallPrint({ width: WIDTH, height: HEIGHT, left: 24, apart: 60, dot: 3 });
const chat = () => pdf('chat.pdf', [{
  size: [WIDTH, HEIGHT],
  draw: async (page, { doc }) => {
    const paint = (x: number, y: number) => (print.isInk(x, y) ? '#101010' : x > 400 && y % 500 > 200 ? grain(x, y) : '#ffffff');
    page.drawImage(await doc.embedJpg(jpeg('chat.jpg', WIDTH, HEIGHT, paint, { quality: 0.95 }).bytes), { x: 0, y: 0, width: WIDTH, height: HEIGHT });
  },
}]);

test('the small print on a very long page can still be read when the file is as small as it gets', async ({ page, site, looks }) => {
  const original = await chat();
  // No file with this picture gets down to that.
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"10","unit":"kb"}' } });
  await site.drop(original);
  await expect(page.getByText('Any smaller, and small print in them could no longer be read.')).toBeVisible();
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.bytes.length).toBeLessThan(original.bytes.length / 2);

  const look = await looks.pdf(saved);
  expect(look).toBeNear({ width: WIDTH, height: HEIGHT });
  expect(print.readOn(look)).toEqual(print.lines);
});
