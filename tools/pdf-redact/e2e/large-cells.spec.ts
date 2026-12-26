import { expect, rawPdf, stream, test, type Look } from '@jackofsome/e2e';

// As on most screens of today. With twice the pixels, a cell has no room at half the zoom.
test.use({ deviceScaleFactor: 2 });

/** So small that all of it is on the screen of a phone too. */
const [WIDTH, HEIGHT] = [100, 140];
/** How far above the foot of the page the two numbers stand. The digits are 47 points wide in all, and 7.2 high. */
const FEET = [100, 30];

/**
 * A page with a number in each half, and next to it a red square of ten points. They stand in two patterns whose cells have
 * sides of 1300 points. pdf.js draws a cell on a canvas of its own, of 3000 pixels a side at most or as many as the page has,
 * and cuts off what goes beyond that. The upper pattern is seen once, and is drawn by itself because of how its colours blend.
 * Of the lower one a cell begins in the middle of its half. The number stands in the one before that, near its end.
 */
function patterns() {
  const cell = (start: string, y: number, begins: number) =>
    stream(`${start} BT /F1 10 Tf 10 ${y} Td (4417 1234) Tj ET 1 0 0 rg 70 ${y} 10 10 re f`, `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1
      /BBox [0 0 1300 1300] /XStep 1300 /YStep 1300 /Matrix [1 0 0 1 0 ${begins}] /Resources << /Font << /F1 7 0 R >> /ExtGState << /Dark << /BM /Multiply >> >> >>`);
  return rawPdf('patterns.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Contents 4 0 R /Resources << /Pattern << /Once 5 0 R /Twice 6 0 R >> >> >>`,
    4: stream(`/Pattern cs /Once scn 0 70 ${WIDTH} 70 re f /Twice scn 0 0 ${WIDTH} 70 re f`),
    5: cell('/Dark gs', 100, 0),
    6: cell('', 1280, 50),
    7: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  });
}

test('what stands in a pattern larger than the page is on the screen where the file says, at every zoom', async ({ page, site, looks }) => {
  await site.open('/pdf-redact');
  await site.drop(patterns());
  const paper = page.getByRole('region', { name: 'Page 1', exact: true });
  const canvas = paper.locator('canvas');
  await expect(canvas).toBeVisible();
  for (let zoom = 0; zoom < 4; zoom++) {
    if (zoom > 0) {
      // The page is drawn anew for each zoom. Until that is done, the last canvas is stretched.
      const last = await canvas.elementHandle();
      await page.getByRole('button', { name: 'Zoom in' }).click();
      await page.waitForFunction((last) => !last!.isConnected, last);
    }
    let look!: Look;
    // Firefox shows a canvas only a moment after it is in the page.
    await expect.poll(async () => (look = await looks.screen(paper)).find('#ff0000', 40), `a red square, at zoom ${zoom}`).not.toBeNull();
    const point = look.width / WIDTH;
    const half = Math.floor(look.height / 2);
    for (const [index, foot] of FEET.entries()) {
      const square = look.part({ x: 0, y: index * half, width: look.width, height: half }).find('#ff0000', 40);
      expect(square, `${index === 0 ? 'above' : 'below'}, with ${point.toFixed(2)} pixels a point`)
        .toBeNear({ x: 70 * point, y: (HEIGHT - foot - 10) * point - index * half, width: 10 * point, height: 10 * point }, 1.5);
    }
  }
});

test('what stands in a pattern larger than the page is under its box in the file too', async ({ page, site, looks }) => {
  await site.open('/pdf-redact');
  // With 200 dots an inch, a cell would have 3611 pixels a side.
  await site.drop(patterns());
  const boxes = FEET.map((foot) => ({ top: HEIGHT - foot - 12, bottom: HEIGHT - foot + 5 }));
  for (const { top, bottom } of boxes) await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [6, top], [62, bottom], WIDTH);
  const saved = await looks.pdf(await site.download(page.getByRole('button', { name: 'Download PDF' })));

  const edges = [0, ...boxes.flatMap(({ top, bottom }) => [top - 4, bottom + 4]), HEIGHT];
  for (let at = 0; at < edges.length; at += 2) {
    expect(saved.part({ x: 0, y: edges[at]!, width: WIDTH, height: edges[at + 1]! - edges[at]! }), `between ${edges[at]} and ${edges[at + 1]}`).toLookLike('#ffffff');
  }
  // The rest of each pattern is still there, and where it belongs.
  expect(FEET.map((foot) => saved.at(75, HEIGHT - foot - 5))).toEqual(['#ff0000', '#ff0000']);
});
