import { expect, png, test, type Locator, type Page, type Place, type Site } from '@jackofsome/e2e';
import { button, canvas, RED } from './lines.ts';

// How large marks are goes by what is seen of the picture, and not by what was cropped away. Which size comes of which part is
// in `test/sizes.test.ts`.

const [WIDTH, HEIGHT] = [2400, 1800];
const SENTENCE = 'The tenant pays the rent by bank transfer, with the costs for water.';

const uncrop = (page: Page) => button(page, 'Bring back the whole image');
const number = (page: Page, count: number) => page.getByRole('application', { name: `Number ${count}`, exact: true });

async function openPhoto(site: Site): Promise<void> {
  await site.open('/annotate');
  await site.drop(png('photo.png', WIDTH, HEIGHT, '#ffffff'));
}

/** Leaves a quarter of its width, and tells how many pixels that is. There is room for all of them on every screen, so the canvas has as many. */
async function crop(page: Page, site: Site): Promise<number> {
  await button(page, 'Crop').click();
  await site.drag(canvas(page), [900, 700], [1500, 1150], WIDTH);
  await expect(uncrop(page)).toBeVisible();
  return widthOf(page);
}
const widthOf = (page: Page) => canvas(page).evaluate((canvas: HTMLCanvasElement) => canvas.width);

/** How high something on the picture is, in pixels of the picture. */
async function heightOf(page: Page, thing: Locator, width: number): Promise<number> {
  return ((await thing.boundingBox())!.height * width) / (await canvas(page).boundingBox())!.width;
}

async function putNumber(page: Page, site: Site, at: Place, width: number): Promise<void> {
  await button(page, 'Number').click();
  await site.clickAt(canvas(page), at, width);
}

test('what is put on a part that was cropped is as large as on a picture of that size, and a sentence has room', async ({ page, site, looks }) => {
  /** One mark of each kind, and where they are in the file. */
  const markUp = async () => {
    const width = await widthOf(page);
    await button(page, 'Arrow').click();
    await site.drag(canvas(page), [40, 80], [200, 80], width);
    await button(page, 'Pen').click();
    await site.drag(canvas(page), [300, 80], [400, 80], width);
    await putNumber(page, site, [500, 80], width);
    await button(page, 'Text').click();
    await site.clickAt(canvas(page), [40, 220], width);
    await page.keyboard.insertText(SENTENCE);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.keyboard.press('Escape');
    const look = await looks.picture(await site.download(button(page, 'Download')));
    const redIn = (x: number, y: number, width: number, height: number) => look.part({ x, y, width, height }).find(RED, 60)!;
    return { look, arrow: redIn(0, 0, 260, 170), pen: redIn(260, 0, 160, 170), number: redIn(420, 0, 150, 170), text: redIn(0, 170, look.width, look.height - 170) };
  };
  await openPhoto(site);
  await crop(page, site);
  const cropped = await markUp();
  await site.drop(png('part.png', cropped.look.width, cropped.look.height, '#ffffff'), page.locator('main'));
  await expect(uncrop(page)).toHaveCount(0);
  const byItself = await markUp();
  for (const mark of ['arrow', 'pen', 'number', 'text'] as const) expect(cropped[mark], `The ${mark}`).toBeNear(byItself[mark], 3);
});

test('a mark from before a crop keeps its size, and so do the three that it can have', async ({ page, site }) => {
  await openPhoto(site);
  await putNumber(page, site, [1000, 800], WIDTH);
  const large = await heightOf(page, number(page, 1), WIDTH);
  const width = await crop(page, site);
  expect(await heightOf(page, number(page, 1), width)).toBeCloseTo(large, 0);
  await putNumber(page, site, [400, 300], width);
  const small = await heightOf(page, number(page, 2), width);
  expect(small).toBeLessThan(large / 2);

  // For this one "Thick" is not that of the small ones, or it would get thinner by it.
  await number(page, 1).focus();
  await expect(button(page, 'Medium')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Thick').click();
  await expect(button(page, 'Thick')).toHaveAttribute('aria-pressed', 'true');
  expect(await heightOf(page, number(page, 1), width)).toBeCloseTo((large * 7) / 4, 0);
  await button(page, 'Medium').click();

  await uncrop(page).click();
  await putNumber(page, site, [400, 1500], WIDTH);
  for (const [count, height] of [[1, large], [2, small], [3, large]] as const) expect(await heightOf(page, number(page, count), WIDTH), `Number ${count}`).toBeCloseTo(height, 0);
  // Without that one, and then in the part again.
  for (let step = 0; step < 2; step++) await button(page, 'Undo').click();
  await expect(uncrop(page)).toBeVisible();
  await putNumber(page, site, [200, 300], width);
  expect(await heightOf(page, number(page, 3), width)).toBeCloseTo(small, 0);
});

test('around the part that is being chosen the picture gets dark, and nothing beside it', async ({ page, site, looks }) => {
  await site.open('/annotate');
  await site.drop(png('small.png', 240, 160, '#ffffff'));
  await button(page, 'Crop').click();
  await site.comeToRest();
  const { x, y, height } = (await canvas(page).boundingBox())!;
  const beside = () => page.screenshot({ clip: { x: x - 40, y: y - 10, width: 36, height: height + 20 } });
  const corner = async () => (await looks.picture({ bytes: await page.screenshot({ clip: { x: x + 4, y: y + 4, width: 8, height: 8 } }) })).at(4, 4);
  const before = await beside();
  expect(await corner()).toBe('#ffffff');
  await site.drag(canvas(page), [60, 40], [180, 120], 240, async () => {
    expect(await corner()).toMatch(/^#7[2-4]7[2-4]7[2-4]$/);
    expect((await beside()).equals(before)).toBe(true);
  });
});

test('turning the phone changes no size, neither before a crop nor after it', async ({ page, site }) => {
  const { width: across, height: down } = page.viewportSize()!;
  await openPhoto(site);
  await putNumber(page, site, [1000, 800], WIDTH);
  await page.setViewportSize({ width: down, height: across });
  await putNumber(page, site, [1300, 1000], WIDTH);
  expect(await heightOf(page, number(page, 2), WIDTH)).toBeCloseTo(await heightOf(page, number(page, 1), WIDTH), 0);
  const width = await crop(page, site);
  await putNumber(page, site, [400, 100], width);
  await page.setViewportSize({ width: across, height: down });
  await putNumber(page, site, [200, 400], width);
  expect(await heightOf(page, number(page, 4), width)).toBeCloseTo(await heightOf(page, number(page, 3), width), 0);
});

test('a text that is open while the crop is taken back keeps its letters', async ({ page, site }) => {
  await openPhoto(site);
  const width = await crop(page, site);
  await button(page, 'Text').click();
  await site.clickAt(canvas(page), [100, 200], width);
  await page.keyboard.insertText('Sofia');
  const box = page.locator('[data-draft]');
  const height = await heightOf(page, box, width);
  // By voice, which does not take the focus from the text first.
  await button(page, 'Undo').dispatchEvent('click');
  await expect(uncrop(page)).toHaveCount(0);
  await expect(button(page, 'Medium')).toHaveAttribute('aria-pressed', 'true');
  expect(await heightOf(page, box, WIDTH)).toBeCloseTo(height, 0);
  await button(page, 'Thick').click();
  expect(await heightOf(page, box, WIDTH)).toBeCloseTo((height * 7) / 4, 0);
});
