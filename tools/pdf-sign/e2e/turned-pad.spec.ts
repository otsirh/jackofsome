import { expect, pdf, test, type Box, type Locator, type Page, type Place, type Site } from '@jackofsome/e2e';

const BLUE = '#1c3296';
const ON_ITS_SIDE = { width: 844, height: 390 };
const UPRIGHT = { width: 390, height: 844 };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** What it has to measure to be in proportion to another. The edges are soft, so it may be a pixel more or less on each side. */
const inShapeOf = (other: Box, { width }: Box) => ({ width, height: (width * other.height) / other.width });

async function openPad(page: Page, site: Site): Promise<Locator> {
  await site.open('/pdf-sign');
  // With nothing written on it: the grey edges of letters are hard to tell from ink.
  await site.drop(await pdf('empty.pdf', ['']));
  await button(page, 'Signature').click();
  return page.getByRole('dialog').locator('canvas');
}

/** Draws a line from one place on the pad to the next. */
async function draw(page: Page, pad: Locator, ...places: Place[]): Promise<void> {
  const { x, y } = (await pad.boundingBox())!;
  for (const [index, [across, down]] of places.entries()) {
    await page.mouse.move(x + across, y + down, { steps: index === 0 ? 1 : 10 });
    if (index === 0) await page.mouse.down();
  }
  await page.mouse.up();
}

test('a signature stays whole when the phone is turned, and goes on under the finger', async ({ page, site, looks }) => {
  await page.setViewportSize(ON_ITS_SIDE);
  const pad = await openPad(page, site);
  /** Where the ink is. All of it has to be on the pad, and not run into the edge. */
  const ink = async () => {
    const look = await looks.screen(pad);
    const found = look.find(BLUE, 90)!;
    expect(Math.min(found.x, found.y, look.width - found.x - found.width, look.height - found.y - found.height)).toBeGreaterThan(0);
    return found;
  };
  await draw(page, pad, [20, 150], [260, 30], [500, 150]);
  const drawn = await ink();
  expect(drawn).toBeNear({ x: 20, y: 30, width: 480, height: 120 }, 4);

  await page.setViewportSize(UPRIGHT);
  await expect.poll(async () => (await pad.boundingBox())!.width).toBeLessThan(400);
  const turned = await ink();
  expect(turned.width).toBeGreaterThan(240);
  expect(turned).toBeNear(inShapeOf(drawn, turned), 2);

  // A line above it. On the pad as it was before, there would have been no room for it there.
  await draw(page, pad, [40, 12], [280, 12]);
  const look = await looks.screen(pad);
  expect(look.part({ x: 0, y: 0, width: look.width, height: 24 }).find(BLUE, 90)).toBeNear({ x: 40, y: 11, width: 240, height: 2 }, 2);
  const signed = await ink();

  await page.setViewportSize(ON_ITS_SIDE);
  await expect.poll(async () => (await pad.boundingBox())!.width).toBeGreaterThan(400);
  const turnedBack = await ink();
  expect(turnedBack).toBeNear(inShapeOf(signed, turnedBack), 2);

  await button(page, 'Place signature').click();
  const saved = await site.download(button(page, 'Download PDF'));
  const placed = (await looks.pdf(saved, { scale: 3 })).find(BLUE, 90)!;
  expect(placed).toBeNear(inShapeOf(signed, placed), 4);
});

/** How many pixels the canvas has for one of the page, across and down. If it is not those of the screen, what is on it is blurred, or out of shape. */
const sharpness = (pad: Locator) => pad.evaluate((canvas: HTMLCanvasElement) => {
  const { width, height } = canvas.getBoundingClientRect();
  return { across: canvas.width / width / devicePixelRatio, down: canvas.height / height / devicePixelRatio };
});

test('what is on the pad stays sharp and in shape when only the pad gets another size', async ({ page, site }) => {
  const pad = await openPad(page, site);
  await draw(page, pad, [20, 150], [200, 30]);
  // More than once: something that arrives late for the editor behind the dialog can draw the pad anew by chance.
  for (const [width, height] of [[240, 150], [400, 120], [300, 200]] as const) {
    await pad.evaluate((canvas, [width, height]) => {
      Object.assign(canvas.parentElement!.style, { width: `${width}px`, height: `${height}px` });
    }, [width, height]);
    await expect.poll(() => pad.boundingBox()).toBeNear({ width, height }, 2);
    await expect.poll(() => sharpness(pad), `${width} by ${height}`).toBeNear({ across: 1, down: 1 }, 0.01);
  }
});

test('it gets sharper when the browser zooms in', async ({ page, site, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium lets a test zoom');
  // So wide that the pages and the pad keep their size. Otherwise they would all be drawn anew because of that.
  const [width, height] = [1600, 900];
  await page.setViewportSize({ width, height });
  const pad = await openPad(page, site);
  await draw(page, pad, [20, 150], [200, 30]);
  const browser = await page.context().newCDPSession(page);
  for (const zoom of [1.1, 1.25, 1]) {
    // This is all that zooming is for a page. With only the ratio changed, Chromium would not tell the page of it.
    const room = { width: Math.round(width / zoom), height: Math.round(height / zoom) };
    await browser.send('Emulation.setDeviceMetricsOverride', { ...room, deviceScaleFactor: zoom, mobile: false });
    await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBeCloseTo(zoom, 3);
    await expect.poll(() => sharpness(pad), `zoomed to ${zoom}`).toBeNear({ across: 1, down: 1 }, 0.01);
  }
});
