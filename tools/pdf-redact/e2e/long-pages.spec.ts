import { expect, rawPdf, stream, test } from '@jackofsome/e2e';

/** A chat that a phone has saved as one page, two hundred inches long. */
const [WIDTH, HEIGHT] = [390, 14_400];
/** How far above the foot of the page its last line stands, which is a number of an account. */
const ABOVE = 40;

const chat = rawPdf('chat.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`,
  4: stream(`BT /F1 10 Tf 20 ${ABOVE} Td (4417 1234) Tj ET`),
  5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
});

test('a box at the foot of a very long page is where it was drawn, and nothing of the number shows beside it', async ({ page, site, looks }) => {
  await site.open('/pdf-redact');
  await site.drop(chat);
  // The digits are 7.2 points high, and the box leaves a point and a half free above and below them.
  const box = { x: 15, y: HEIGHT - ABOVE - 8.7, width: 60, height: 10.2 };
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [box.x, box.y], [box.x + box.width, box.y + box.height], WIDTH);
  const saved = await looks.pdf(await site.download(page.getByRole('button', { name: 'Download PDF' })));

  expect([saved.width, saved.height]).toEqual([WIDTH, HEIGHT]);
  // The mouse works in whole pixels of the window, and on a phone one of those is more than a point of this page.
  const within = 2;
  const rows = (from: number, to: number) => saved.part({ x: 0, y: Math.ceil(from), width: WIDTH, height: Math.floor(to) - Math.ceil(from) });
  expect(rows(box.y + box.height + within, HEIGHT), 'below the box').toLookLike('#ffffff');
  expect(rows(HEIGHT - 100, box.y - within), 'above the box').toLookLike('#ffffff');
  // It comes out a little larger than it was drawn.
  expect(saved.find('#000000', 60)).toBeNear({ x: box.x - 1.5, y: box.y - 1.5, width: box.width + 3, height: box.height + 3 }, within);
});
