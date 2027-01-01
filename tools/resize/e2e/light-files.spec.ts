import { expect, grain, png, test, type Paint, type TestFile } from '@jackofsome/e2e';
import sharp from 'sharp';

/** Any number, but always the same one for the same two. */
const dice = (one: number, other: number) => parseInt(grain(one, other).slice(1), 16);
/** Small letters as on a screen, some lines of them red, some blue and some green. */
const screen: Paint = (x, y) => {
  const line = Math.floor(y / 14);
  const letter = dice(Math.floor(x / 8), line) % 26;
  const isInk = x % 8 < 6 && y % 14 < 9 && dice(letter * 8 + (x % 8), y % 14) % 5 < 2;
  return isInk ? ['#c02020', '#2040c0', '#208040'][line % 3]! : '#ffffff';
};
/** As a scanner gives it: a sheet of letters in gray, on paper that is never quite even. */
async function scan(width: number, height: number): Promise<TestFile> {
  let any = 1;
  const pixels = Uint8Array.from({ length: width * height }, (_, at) => {
    any ^= any << 13;
    any ^= any >>> 17;
    any ^= any << 5;
    const [x, y] = [at % width, Math.floor(at / width)];
    return (x % 24 < 15 && y % 40 < 22 && (Math.floor(x / 5) * 7 + Math.floor(y / 6) * 5) % 9 < 4 ? 50 : 225) + ((any >>> 8) % 20);
  });
  return { name: 'scan.png', bytes: new Uint8Array(await sharp(pixels, { raw: { width, height, channels: 1 } }).png({ compressionLevel: 1 }).toBuffer()) };
}

test('a picture of a screen becomes a light PNG, and keeps every pixel', async ({ page, site, looks }) => {
  // In a format from which it cannot be handed over as it is.
  const original = { name: 'screen.webp', bytes: new Uint8Array(await sharp(png('screen.png', 900, 600, screen).bytes).webp({ lossless: true }).toBuffer()) };
  await site.open('/resize');
  await site.drop(original);
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.bytes.length).toBeLessThan(80_000);
  expect(await looks.picture(saved)).toLookLike(await looks.picture(original), { within: 0 });
});

test('a scan that has to fit under a limit keeps more of its pixels', async ({ page, site, looks }) => {
  await site.open('/resize');
  await site.drop(await scan(1800, 2400));
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  await page.getByRole('textbox', { name: 'File up to' }).fill('1 MB');
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.bytes.length).toBeLessThanOrEqual(1_000_000);
  const { width, height } = await looks.picture(saved);
  expect(width).toBeGreaterThan(900);
  expect(width / height).toBeCloseTo(0.75, 2);
});
