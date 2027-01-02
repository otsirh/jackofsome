import { expect, png, test, type Box, type Look, type Looks, type Page, type Site, type TestFile } from '@jackofsome/e2e';

// Nothing that comes out may depend on what is hidden or cropped away, not even by one shade in one pixel: with a PIN
// under a box, someone could try them all until the picture comes out the same. So each test does the same to two
// pictures, the second of which has nothing at all where the first one can no longer be seen.

const canvas = (page: Page) => page.getByRole('img', { name: 'Image with annotations' });
/** There for as long as the picture is cropped. */
const uncrop = (page: Page) => page.getByRole('button', { name: 'Bring back the whole image' });

/** The canvas pixel by pixel. In a screenshot a phone would have made it smaller. */
async function shown(page: Page): Promise<TestFile> {
  const address = await canvas(page).evaluate((element) => (element as HTMLCanvasElement).toDataURL());
  return { name: 'screen.png', bytes: Buffer.from(address.split(',')[1]!, 'base64') };
}

/** The finished file. */
const save = (page: Page, site: Site) => site.download(page.getByRole('button', { name: 'Download' }));

/** What goes to the clipboard. Only Chromium lets a test look in there, so the page keeps it. */
async function copy(page: Page): Promise<TestFile> {
  await page.evaluate(() => {
    navigator.clipboard.write = async ([item]) => void Object.assign(window, { copied: await item!.getType('image/png') });
  });
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Copy', exact: true })).toHaveText('Copied');
  const bytes = await page.evaluate(async () => new Uint8Array(await (window as unknown as { copied: Blob }).copied.arrayBuffer()));
  return { name: 'copy.png', bytes };
}

const isSame = (one: TestFile, other: TestFile) => Buffer.from(one.bytes).equals(other.bytes);

/** Every pixel has a colour of its own, which says where it is. */
const place = (x: number, y: number, width: number) => `#${(y * width + x).toString(16).padStart(6, '0')}`;

/**
 * Where the pixels were that are still to be seen in `look`, a part of a picture `wide` pixels wide. Firefox on Windows gives
 * back some colours one apart, on some computers and always the same ones, and then a pixel would count as another one.
 */
function placesIn({ width, pixels }: Look, wide: number): Set<number> {
  const places = new Set<number>();
  const moved = new Map<number, number>();
  const each = (use: (at: number, place: number) => void) => {
    for (let index = 0; index < pixels.length / 4; index++) use(index * 4, Math.floor(index / width) * wide + (index % width));
  };
  // How far the part has moved is the same for all of it, so most of its pixels agree on that.
  each((at, place) => {
    const by = pixels[at]! * 65536 + pixels[at + 1]! * 256 + pixels[at + 2]! - place;
    moved.set(by, (moved.get(by) ?? 0) + 1);
  });
  const by = [...moved].reduce((most, other) => (other[1] > most[1] ? other : most))[0];
  each((at, place) => {
    const own = place + by;
    if ([own >> 16, (own >> 8) & 255, own & 255].every((part, index) => Math.abs(pixels[at + index]! - part) <= 1)) places.add(own);
  });
  return places;
}

/**
 * Does the same to two pictures, and what comes out has to be the same to the last byte. `whole` is what comes out at its
 * full size: every pixel of the first picture that is still in there says so itself, and where the others were, the second
 * picture is empty. Returns how many pixels of `whole` are covered: if none were, this would find nothing either.
 */
async function expectNoTrace(looks: Looks, [width, height]: [number, number], use: (picture: TestFile) => Promise<{ whole: TestFile; [name: string]: TestFile }>): Promise<number> {
  const first = await use(png('picture.png', width, height, place));
  const whole = await looks.picture(first.whole);
  const seen = placesIn(whole, width);

  const second = await use(png('picture.png', width, height, (x, y) => (seen.has(y * width + x) ? place(x, y, width) : '#00000000')));
  for (const [name, expected] of Object.entries(first)) {
    const received = second[name]!;
    // Says how many pixels differ, and shows where.
    if (!isSame(received, expected)) expect.soft(await looks.picture(received), name).toLookLike(await looks.picture(expected), { within: 0 });
    expect.soft(isSame(received, expected), `${name}: the same to the last byte`).toBe(true);
  }
  return whole.width * whole.height - seen.size;
}

test('what is hidden or cropped away leaves no trace in the file or the copy, not even while a box is drawn', async ({ page, site, looks }) => {
  // Wider than the window, so on the screen it is made smaller. Not in `webkit`, which has two pixels there for one of the window's.
  const [width, height] = [1600, 340];
  const crop = { x: 41.3, y: 20.7, width: 1500.4, height: 300.2 };
  // Of all sizes and all over the picture, each at another fraction of a pixel, and none where the one before it is.
  const boxes = Array.from({ length: 13 }, (_, number) => {
    const share = (step: number) => ((number + 1) * step) % 1;
    return { x: share(0.618034) * 1400, y: share(0.754878) * 290, width: 40 + share(0.56984) * 300, height: 8 + share(0.819173) * 40 };
  });
  const covered = await expectNoTrace(looks, [width, height], async (picture) => {
    await site.open('/annotate');
    await site.drop(picture);
    await page.getByRole('button', { name: 'Crop' }).click();
    await site.drag(canvas(page), [crop.x, crop.y], [crop.x + crop.width, crop.y + crop.height], width);
    await expect(uncrop(page)).toBeVisible();

    await page.getByRole('button', { name: 'Hide' }).click();
    // On a phone this hint has more lines than the one before, and it comes only once the button has been let go.
    await expect(page.getByText('Drag over what must not be seen.').first()).toBeVisible();
    const area = (await canvas(page).boundingBox())!;
    const scale = area.width / crop.width;
    const draw = async ({ x, y, width, height }: Box) => {
      await page.mouse.move(area.x + x * scale, area.y + y * scale);
      await page.mouse.down();
      await page.mouse.move(area.x + (x + width) * scale, area.y + (y + height) * scale);
    };
    for (const box of boxes.slice(1)) {
      await draw(box);
      await page.mouse.up();
    }
    const before = await shown(page);
    await draw(boxes[0]!);
    // The page draws what the mouse did a moment later.
    let drawing = before;
    await expect.poll(async () => isSame((drawing = await shown(page)), before)).toBe(false);
    await page.mouse.up();
    return { drawing, drawn: await shown(page), copied: await copy(page), whole: await save(page, site) };
  });
  expect(covered).toBeGreaterThan(60_000);
});

test('what is hidden or cropped away leaves no trace in a file made smaller for lack of room', async ({ page, site, looks }) => {
  // As long as a whole conversation, and so narrow that it is quick to draw.
  const [width, height] = [30, 25_000];
  const covered = await expectNoTrace(looks, [width, height], async (picture) => {
    await site.open('/annotate');
    await site.drop(picture);
    await page.getByRole('button', { name: 'Hide' }).click();
    await site.drag(canvas(page), [5, 21], [23, 36], width);
    // The picture is made smaller in pieces, and this is about where the first two meet.
    await site.drag(canvas(page), [7, 1016], [25, 1047], width);
    await page.getByRole('button', { name: 'Crop' }).click();
    await site.pointAt(canvas(page), { x: 3, y: 5 });
    await page.mouse.down();
    // The window shows only a part of it, so the page is scrolled with the button down. Firefox does not hear of a mouse far below.
    await canvas(page).evaluate((element) => element.scrollIntoView({ block: 'end', behavior: 'instant' }));
    const { x, y } = (await canvas(page).boundingBox())!;
    await page.mouse.move(x + 27, y + 24_900);
    await page.mouse.up();
    await expect(uncrop(page)).toBeVisible();
    const whole = await shown(page);
    // As on an older iPhone: a canvas that is too large takes the drawing without a word, and stays empty.
    await page.evaluate(() => {
      const { getImageData } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.getImageData = function (...where: Parameters<typeof getImageData>) {
        const data = getImageData.apply(this, where);
        if (this.canvas.height > 16_383) data.data.fill(0);
        return data;
      };
    });
    const smaller = await save(page, site);
    await expect(page.getByRole('status')).toContainText('it came out smaller');
    return { whole, smaller };
  });
  // The boxes are 18 by 15 and 18 by 31 pixels.
  expect(covered).toBeGreaterThan(800);
});
