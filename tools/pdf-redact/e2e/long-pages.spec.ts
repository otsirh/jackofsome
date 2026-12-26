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
  expect(saved.find('#000000', 60)).toBeNear({ x: box.x - 0.7, y: box.y - 0.7, width: box.width + 1.4, height: box.height + 1.4 }, within);
});

test('a page too long for one picture keeps its 200 dots an inch, and nothing shows where its pictures meet', async ({ page, site, looks }) => {
  const [width, height] = [100, 6100];
  // A blue stripe all the way down, and beside it a red mark at every hundredth point. The marks are in a pattern as large as the page.
  const marks = Array.from({ length: 60 }, (_, index) => 50 + index * 100);
  const strip = rawPdf('strip.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R /Resources << /Pattern << /Marks 5 0 R >> >> >>`,
    4: stream(`0 0.2 0.4 rg 60 0 20 ${height} re f /Pattern cs /Marks scn 0 0 50 ${height} re f`),
    5: stream(`1 0 0 rg ${marks.map((y) => `20 ${height - y - 6} 20 6 re`).join(' ')} f`, `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 ${width} ${height}] /XStep ${width} /YStep ${height} /Resources << >>`),
  });
  await site.open('/pdf-redact');
  await site.drop(strip);
  // It lies across the place where the first two pictures meet.
  const box = { x: 10, y: 910, width: 80, height: 100 };
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [box.x, box.y], [box.x + box.width, box.y + box.height], width);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  const sizes = [...Buffer.from(saved.bytes).toString('latin1').matchAll(/\/Width (\d+)\s+\/Height (\d+)/g)].map(([, across, down]) => [Number(across), Number(down)]);
  expect([...new Set(sizes.map(([across]) => across))], 'pixels across').toEqual([Math.round((width * 200) / 72)]);
  expect(sizes.reduce((sum, [, down]) => sum + down!, 0), 'pixels down').toBeGreaterThan((height * 200) / 72 - 1);

  // In its own size, and in one in which no picture ends between two pixels.
  for (const scale of [1, 1.37]) {
    const look = await looks.pdf(saved, { scale });
    const part = (x: number, y: number, across: number, down: number) => look.part({ x: Math.round(x * scale), y: Math.round(y * scale), width: Math.round(across * scale), height: Math.round(down * scale) });
    expect(part(63, 0, 14, box.y - 3), 'the stripe above the box').toLookLike('#003366');
    expect(part(63, box.y + box.height + 3, 14, height - box.y - box.height - 3), 'the stripe below the box').toLookLike('#003366');
    expect(look.find('#000000', 20), 'the box').toBeNear({ x: box.x * scale, y: box.y * scale, width: box.width * scale, height: box.height * scale }, 2 * scale);
    for (const y of marks.filter((y) => y < box.y - 10 || y > box.y + box.height)) {
      expect(part(10, y - 7, 40, 20).find('#ff0000', 60), `the mark at ${y}`).toBeNear({ x: 10 * scale, y: 7 * scale, width: 20 * scale, height: 6 * scale }, 1.5);
    }
  }
});

test('a picture in one colour that is as long as its page is saved whole, where so large a canvas stays empty', async ({ page, site, looks }) => {
  // As in Safari on an older iPhone.
  await page.addInitScript(() => {
    const { drawImage } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...how: unknown[]) {
      if (this.canvas.width * this.canvas.height <= 4096 * 4096) drawImage.apply(this, how as Parameters<typeof drawImage>);
    };
  });
  // Of few dots, but pdf.js draws all of them at once, and with 200 dots an inch that is more than such a phone can.
  const [width, height] = [390, 6100];
  await site.open('/pdf-redact');
  await site.drop(rawPdf('stencil.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R /Resources << /XObject << /X 5 0 R >> >> >>`,
    4: stream(`0 0.2 0.4 rg ${width} 0 0 ${height} 0 0 cm /X Do`),
    5: stream(new Uint8Array(61), '/Type /XObject /Subtype /Image /Width 8 /Height 61 /ImageMask true /BitsPerComponent 1'),
  }));
  const box = { x: 50, y: 50, width: 100, height: 40 };
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [box.x, box.y], [box.x + box.width, box.y + box.height], width);
  const saved = await looks.pdf(await site.download(page.getByRole('button', { name: 'Download PDF' })));
  expect(saved.find('#000000', 20)).toBeNear(box, 3);
  expect(saved.part({ x: 0, y: box.y + box.height + 4, width, height: height - box.y - box.height - 4 }), 'the picture below the box').toLookLike('#003366');
});
