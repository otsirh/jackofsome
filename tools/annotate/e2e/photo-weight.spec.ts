import { expect, grain, png, test, type Page, type Paint, type TestFile } from '@jackofsome/e2e';
import sharp, { type Sharp } from 'sharp';

const [WIDTH, HEIGHT] = [600, 400];
/** Any number, but always the same one for the same two. */
const dice = (one: number, other: number) => parseInt(grain(one, other).slice(1), 16);

/** Hills in a soft light, with the noise that a camera adds to it. */
const photo: Paint = (x, y) => {
  const light = 120 + 60 * Math.sin(x / 90) + 40 * Math.cos(y / 70) + (dice(x, y) % 24);
  return `#${[light, light * 0.8 + 20, light * 0.6 + 40].map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
};
/** Small letters on white, some rows of them red, some blue and some green. */
const screenshot: Paint = (x, y) => {
  const row = Math.floor(y / 14);
  const letter = dice(Math.floor(x / 8), row) % 26;
  const isInk = x % 8 < 6 && y % 14 < 9 && dice(letter * 8 + (x % 8), y % 14) % 5 < 2;
  return isInk ? ['#c02020', '#2040c0', '#208040'][row % 3]! : '#ffffff';
};

/** The picture as another program packs it. */
async function packed(name: string, paint: Paint, pack: (picture: Sharp) => Sharp): Promise<TestFile> {
  return { name, type: `image/${name.split('.').pop()}`, bytes: await pack(sharp(png(name, WIDTH, HEIGHT, paint).bytes).removeAlpha()).toBuffer() };
}

const canvas = (page: Page) => page.getByRole('img', { name: 'Image with annotations' });
const download = (page: Page) => page.getByRole('button', { name: 'Download' });

test('a photo that came as a WebP or an AVIF does not get many times heavier', async ({ page, site, looks }) => {
  for (const file of [await packed('Морето.webp', photo, (picture) => picture.webp()), await packed('Морето.avif', photo, (picture) => picture.avif({ quality: 80 }))]) {
    await site.open('/annotate');
    await site.drop(file);
    await site.drag(canvas(page), [100, 300], [200, 350], WIDTH);
    const saved = await site.download(download(page));
    expect(saved.name).toBe('Морето-marked.jpg');
    expect(saved.bytes.length).toBeLessThan(4 * file.bytes.length);
    // The arrow is in the lower part.
    const upper = { x: 0, y: 0, width: WIDTH, height: 250 };
    expect((await looks.picture(saved)).part(upper)).toLookLike((await looks.picture(file)).part(upper), { within: 12, except: 0.01 });
  }
});

test('one that has lost nothing so far loses nothing here either', async ({ page, site, looks }) => {
  await site.open('/annotate');
  await site.drop(await packed('Морето.webp', photo, (picture) => picture.webp({ lossless: true })));
  const saved = await site.download(download(page));
  expect(saved.name).toBe('Морето-marked.png');
  expect(await looks.picture(saved)).toLookLike(await looks.picture(png('expected.png', WIDTH, HEIGHT, photo)), { within: 0 });
});

test('small coloured letters stay as sharp as they came', async ({ page, site, looks }) => {
  const file = await packed('Екран.avif', screenshot, (picture) => picture.avif());
  await site.open('/annotate');
  await site.drop(file);
  const saved = await site.download(download(page));
  expect(saved.name).toBe('Екран-marked.png');
  expect(await looks.picture(saved)).toLookLike(await looks.picture(file), { within: 0 });
});
