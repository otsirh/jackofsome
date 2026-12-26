import { expect, pdf, png, test, type Locator } from '@jackofsome/e2e';

test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium lets a test zoom, or drag the window to another screen');
// So wide that the pages keep their size when the browser zooms in by a step. Otherwise they would be drawn anew because of that.
test.use({ viewport: { width: 1600, height: 900 } });

const GREEN = [0x2e, 0x7d, 0x32] as const;

/** Green all over, so that a page that is not drawn yet can be told from one that is. */
const document = (pages: number) => pdf('contract.pdf', Array.from({ length: pages }, () => ({
  draw: async (page) => {
    const { rgb } = await import('@cantoo/pdf-lib');
    const [red, green, blue] = GREEN.map((part) => part / 255) as [number, number, number];
    page.drawRectangle({ x: 0, y: 0, width: 595, height: 842, color: rgb(red, green, blue) });
  },
})));
/** With more than fifty pages, React would take it for a loop without an end if each of them heard of a new screen by itself. */
const contract = await document(60);
/** With more pixels across than any of the screens has. */
const screenshot = png('screenshot.png', 4000, 300, `#${Buffer.from(GREEN).toString('hex')}`);

/** The tools that draw what is in a file, and where they show it. The pad for a signature has a test of its own. */
const TOOLS = [
  ['pdf-sign', contract, '[role=region] canvas'],
  ['pdf-pages', contract, 'li canvas'],
  ['annotate', screenshot, 'main canvas'],
] as const;

/** How many pixels are drawn for each that the screen shows. With less than one the picture is blurred, and with many more it takes memory for nothing. */
const sharpness = (picture: Locator) => picture.evaluate((canvas: HTMLCanvasElement) => {
  const { width, height } = canvas.getBoundingClientRect();
  return { across: canvas.width / width / devicePixelRatio, down: canvas.height / height / devicePixelRatio };
});

/** How many times the picture is missing or not finished while something happens, be it only between two frames. */
async function timesGone(picture: Locator, during: () => Promise<unknown>): Promise<number> {
  const seen = await picture.evaluateHandle((canvas: HTMLCanvasElement, green) => {
    const seen = { gone: 0 };
    const place = canvas.parentElement!;
    const look = () => {
      const canvas = place.querySelector('canvas');
      const middle = canvas?.getContext('2d')!.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
      if (!middle || green.some((part, index) => Math.abs(middle[index]! - part) > 8)) seen.gone++;
    };
    new MutationObserver(look).observe(place, { subtree: true, childList: true, attributes: true });
    return seen;
  }, GREEN);
  await during();
  return seen.evaluate(({ gone }) => gone);
}

for (const [tool, file, pictures] of TOOLS) {
  test(`what ${tool} shows is as sharp as the screen, whichever the window is dragged to and however far it is zoomed`, async ({ page, site }) => {
    await site.open(`/${tool}`);
    await site.drop(file);
    const picture = page.locator(pictures).first();
    await picture.waitFor();
    const before = await sharpness(picture);
    expect(before.across).toBeGreaterThan(0.99);

    const gone = await timesGone(picture, async () => {
      for (const [change, by] of [['moveToScreen', 2], ['zoom', 1.1], ['zoom', 1.25], ['moveToScreen', 1]] as const) {
        await site[change](by);
        await expect.poll(() => sharpness(picture), `${change} ${by}`).toBeNear(before, 0.1);
      }
    });
    expect(gone, 'How many times there was nothing to see, or something half done').toBe(0);
  });
}

/** Runs in the page, before the site does. Counts the canvases on which something is drawn. */
function countDrawings(): void {
  const drawn = new Set<HTMLCanvasElement>();
  Object.assign(window, { drawn });
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...how: Parameters<typeof getContext>) {
    // One on which letters are only measured keeps the size that every canvas has at first.
    if (this.width !== 300 || this.height !== 150) drawn.add(this);
    return getContext.apply(this, how);
  } as typeof getContext;
}

// Of the sixty pages in pdf-sign, only the first two are near.
for (const [tool, file, places, near] of [['pdf-sign', contract, '[role=region]', 2], ['pdf-pages', await document(5), 'li', 5]] as const) {
  test(`${tool} draws each page near the screen once, and once more when the screen gets sharper or the browser zooms`, async ({ page, site }) => {
    // So narrow that zooming gives the pages another size as well.
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.addInitScript(countDrawings);
    const drawings = () => page.evaluate(() => (window as unknown as { drawn: Set<HTMLCanvasElement> }).drawn.size);
    await site.open(`/${tool}`);
    await site.drop(file);
    const pictures = page.locator(places).locator('canvas');
    await expect(pictures).toHaveCount(near);
    const before = await sharpness(pictures.first());
    expect(await drawings(), 'at first').toBe(near);

    for (const [index, [change, by]] of ([['moveToScreen', 2], ['zoom', 1.25]] as const).entries()) {
      await site[change](by);
      for (const picture of await pictures.all()) await expect.poll(() => sharpness(picture), `${change} ${by}`).toBeNear(before, 0.1);
      expect(await drawings(), `${change} ${by}`).toBe((index + 2) * near);
    }
  });
}
