import { expect, png, smallPrint, test, textFile } from '@jackofsome/e2e';

/** A screenshot of a whole chat. It is longer than what every browser is sure to draw at once. */
const [WIDTH, HEIGHT] = [400, 17_000];
/** Where the parts that it is drawn in meet, a line runs across as well. */
const print = smallPrint({ width: WIDTH, height: HEIGHT, left: 40, apart: 100, dot: 2 });
const STRIPE = '#003366';

test('a screenshot of a whole chat can be read in the new file, and nothing shows where its parts meet', async ({ page, site, looks }) => {
  await site.open('/pdf-pages');
  await site.drop(png('chat.png', WIDTH, HEIGHT, (x, y) => (x < 20 ? STRIPE : print.isInk(x, y) ? '#101010' : '#ffffff')));
  // In the window it is seen whole.
  const tile = page.getByRole('listitem').locator('img');
  await expect.poll(() => tile.evaluate((image: HTMLImageElement) => image.naturalHeight / image.naturalWidth)).toBeCloseTo(HEIGHT / WIDTH, 0);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  // The page is as wide as A4, and as long as it takes. So it is drawn here as large as the screenshot was, and much smaller.
  for (const scale of [1, 0.23]) {
    const look = await looks.pdf(saved, { scale: (scale * WIDTH) / 595.28 });
    expect(look).toBeNear({ width: WIDTH * scale, height: HEIGHT * scale }, 1);
    if (scale === 1) expect(print.readOn(look)).toEqual(print.lines);
    const stripe = { x: Math.ceil(5 * scale), y: 0, width: Math.floor(10 * scale), height: look.height };
    expect(look.part(stripe), 'the stripe down its side').toLookLike(STRIPE, { within: 16 });
  }
});

test('a long drawing can be read in the new file, however few units it is wide', async ({ page, site, looks }) => {
  // In the 2200 pixels that any other drawing gets, two of the dots would have to share one.
  const [width, height, dot] = [40, 1000, 0.25];
  const print = smallPrint({ width, height, left: 4, apart: 50, dot });
  let dots = '';
  for (let y = 0; y < height; y += dot) for (let x = 0; x < width; x += dot) if (print.isInk(x, y)) dots += `M${x} ${y}h${dot}v${dot}h-${dot}z`;
  await site.open('/pdf-pages');
  await site.drop(textFile('steps.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><path d="${dots}"/></svg>`));
  const look = await looks.pdf(await site.download(page.getByRole('button', { name: 'Download PDF' })), { scale: 1 });
  expect(look.width).toBe(595);
  // Its picture has whole pixels, so the shape is not quite the same.
  expect(look.height / look.width).toBeCloseTo(height / width, 1);
  expect(print.readOn(look)).toEqual(print.lines);
});

test('a drawing that is a thin strip is taken as well, and all of it is on its page', async ({ page, site, looks }) => {
  const COLORS = ['#c03030', '#30a050', '#3050c0'];
  // With as many pixels as its width is worth it would be 160,000 long, and no browser can draw that.
  const strip = (name: string, size: [number, number], place: (at: number) => string) => textFile(name,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size.join(' ')}">${COLORS.map((color, at) => `<rect ${place(at * 333)} fill="${color}"/>`).join('')}</svg>`);
  await site.open('/pdf-pages');
  await site.drop([strip('lying.svg', [999, 10], (x) => `x="${x}" width="333" height="10"`), strip('upright.svg', [10, 999], (y) => `y="${y}" width="10" height="333"`)]);
  await expect(page.getByRole('listitem').locator('img')).toHaveCount(2);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  const [lying, upright] = [await looks.pdf(saved, { page: 1, scale: 0.05 }), await looks.pdf(saved, { page: 2, scale: 0.05 })];
  for (const [at, color] of COLORS.entries()) {
    const along = (at * 2 + 1) / 6;
    expect(lying.at(lying.width * along, lying.height / 2), `part ${at + 1} of the one that lies`).toBeColor(color, 12);
    expect(upright.at(upright.width / 2, upright.height * along), `part ${at + 1} of the upright one`).toBeColor(color, 12);
  }
});

test('two pictures of 30,000 pixels can be moved and turned like any others', async ({ page, site, looks }) => {
  const [width, height] = [300, 30_000];
  const print = smallPrint({ width, height, left: 40, apart: 250, dot: 2 });
  const chat = (stripe: string) => (x: number, y: number) => (x < 20 ? stripe : print.isInk(x, y) ? '#101010' : '#ffffff');
  const [RED, BLUE] = ['#c03030', '#3050c0'];
  await site.open('/pdf-pages');
  // The second one lies on its left side.
  await site.drop([png('upright.png', width, height, chat(RED)), png('lying.png', height, width, (x, y) => chat(BLUE)(width - 1 - y, x))]);
  await page.getByRole('button', { name: 'Rotate: Page 2' }).click();
  await page.getByRole('button', { name: 'Move earlier: Page 2' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  for (const [at, stripe] of [BLUE, RED].entries()) {
    const look = await looks.pdf(saved, { page: at + 1, scale: width / 595.28 });
    expect(look).toBeNear({ width, height }, 1);
    expect(look.part({ x: 5, y: 0, width: 10, height: look.height }), `the stripe on page ${at + 1}`).toLookLike(stripe, { within: 16 });
    expect(print.readOn(look), `page ${at + 1}`).toEqual(print.lines);
  }
});
