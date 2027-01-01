import { crc32 } from 'node:zlib';
import { expect, grain, jpeg, png, readZip, test, type Page, type Paint, type Site, type TestFile } from '@jackofsome/e2e';
import sharp, { type Sharp } from 'sharp';

// Both sides end where a square of 16 pixels does, in which JPEG and WebP store a picture.
const [WIDTH, HEIGHT] = [480, 336];
/** Any number, but always the same one for the same two. */
const dice = (one: number, other: number) => parseInt(grain(one, other).slice(1), 16);
/** Small letters on white down to the last row, some lines of them red, some blue and some green. */
const letters: Paint = (x, y) => {
  const line = Math.floor(y / 14);
  const letter = dice(Math.floor(x / 8), line) % 26;
  const isInk = x % 8 < 6 && y % 14 < 9 && dice(letter * 8 + (x % 8), y % 14) % 5 < 2;
  return isInk ? ['#c02020', '#2040c0', '#208040'][line % 3]! : '#ffffff';
};
const sheet = sharp(png('letters.png', WIDTH, HEIGHT, letters).bytes).removeAlpha();

/** How other programs pack it, so that it takes up less room than what a browser makes of it. */
const PACKED: Record<string, [name: string, pack: (picture: Sharp) => Sharp][]> = {
  PNG: [['colors.png', (picture) => picture.png({ palette: true })], ['gray.png', (picture) => picture.greyscale().png()]],
  JPG: [['rough.jpg', (picture) => picture.jpeg({ quality: 45 })], ['from-rough-to-fine.jpg', (picture) => picture.jpeg({ quality: 45, mozjpeg: true })]],
  WebP: [['rough.webp', (picture) => picture.webp({ quality: 40 })], ['lossless.webp', (picture) => picture.webp({ lossless: true })]],
};
/** Safari does not write WebP. */
const formatsIn = (browserName: string) => Object.keys(PACKED).filter((format) => format !== 'WebP' || browserName !== 'webkit');
const filesOf = (format: string, change: (picture: Sharp) => Sharp = (picture) => picture): Promise<TestFile[]> =>
  Promise.all(PACKED[format]!.map(async ([name, pack]) => ({ name, bytes: new Uint8Array(await change(pack(sheet.clone())).toBuffer()) })));

/** Where a file of each format says how high it is. */
const say: Record<string, (bytes: Buffer, height: number) => void> = {
  PNG(bytes, height) {
    bytes.writeUInt32BE(height, 20);
    bytes.writeUInt32BE(crc32(bytes.subarray(12, 29)), 29);
  },
  JPG: (bytes, height) => void bytes.writeUInt16BE(height, bytes.findIndex((byte, at) => byte === 0xff && [0xc0, 0xc2].includes(bytes[at + 1]!)) + 5),
  WebP: (bytes, height) => void bytes.writeUInt16LE(height, 28),
};
/** Whether a file still has the last of what is stored in another one, in front of its end. */
const hasEndOf = (saved: TestFile, other: TestFile) => Buffer.from(saved.bytes).includes(other.bytes.subarray(-100, -60));

const maxBytes = (page: Page) => page.getByRole('textbox', { name: 'File up to' });
/** Saves the files again in the format that they have. */
async function open(page: Page, site: Site, format: string, files: TestFile[]): Promise<void> {
  await site.open('/resize');
  await site.drop(files);
  await page.getByRole('button', { name: format, exact: true }).click();
}
const saveAll = async (page: Page, site: Site) => readZip(await site.download(page.getByRole('button', { name: 'Download all' })));
const isSame = (one: TestFile, other: TestFile) => Buffer.from(one.bytes).equals(Buffer.from(other.bytes));

test('a picture that is light already keeps every pixel, and leaves behind what else is in its file', async ({ page, site, looks, browserName }) => {
  for (const format of formatsIn(browserName)) {
    const files = (await filesOf(format, (picture) => picture.withExif({ IFD0: { Copyright: 'Anna Petrova' } })))
      .map(({ name, bytes }) => ({ name, bytes: new Uint8Array(Buffer.concat([bytes, Buffer.from('What was there before, by Anna Petrova')])) }));
    await open(page, site, format, files);
    // The one of the last time is still there.
    await maxBytes(page).fill('');
    const unlimited = await saveAll(page, site);
    for (const [index, { name, bytes }] of files.entries()) {
      const saved = unlimited[index]!;
      expect(saved.bytes.length, name).toBeLessThan(bytes.length);
      expect(await looks.picture(saved)).toLookLike(await looks.picture({ bytes }), { within: 0 });
      expect([bytes, saved.bytes].map((bytes) => Buffer.from(bytes).includes('Anna'))).toEqual([true, false]);
    }
    // A limit that all of them are within changes nothing.
    await maxBytes(page).fill(`${Math.ceil(Math.max(...files.map(({ bytes }) => bytes.length)) / 1000)} kB`);
    for (const [index, saved] of (await saveAll(page, site)).entries()) expect(isSame(saved, unlimited[index]!), `${saved.name}, with a limit`).toBe(true);
  }
});

test('rows that a picture has below its edge are not handed over with it', async ({ page, site, looks, browserName }) => {
  for (const format of formatsIn(browserName)) {
    const [whole] = await filesOf(format);
    // Many rows too many, and a single line of letters within the last squares.
    const files = [256, 324].map((height) => {
      const bytes = Buffer.from(whole!.bytes);
      say[format]!(bytes, height);
      return { name: `${height}.${whole!.name.split('.').pop()}`, height, bytes: new Uint8Array(bytes) };
    });
    await open(page, site, format, files);
    for (const [index, saved] of (await saveAll(page, site)).entries()) {
      expect((await looks.picture(saved)).height).toBe(files[index]!.height);
      expect(hasEndOf(saved, whole!), `${saved.name} holds what is below its edge`).toBe(false);
    }
  }
});

test('letters that were cut off are left behind however pale they are, and a bar code too, and an ordinary picture is taken whatever its size', async ({ page, site, browserName }) => {
  /** The last letters go down to the last row. */
  const pale: Paint = (x, y, ...size) => (letters(x, y + 9, ...size) === '#ffffff' ? '#ffffff' : '#e0e0e0');
  /** In place of those a bar code, in squares of 8 pixels of which nothing is seen any more once it is cut off. */
  const bars: Paint = (x, y, ...size) => (y < HEIGHT - 10 ? pale(x, y, ...size) : y >= HEIGHT - 8 && dice(Math.floor(x / 8), 0) % 2 ? '#000000' : '#ffffff');
  const [withLetters, withBars] = [pale, bars].map((paint) => sharp(png('cut.png', WIDTH, HEIGHT, paint).bytes).removeAlpha()) as [Sharp, Sharp];
  const baseline = (picture: Sharp) => picture.jpeg({ quality: 75 });
  const progressive = (picture: Sharp) => picture.jpeg({ quality: 75, progressive: true });
  const webp = (picture: Sharp) => picture.webp({ quality: 75 });
  /**
   * How many rows go: the last line, or most of it. If a JPEG goes from rough to fine, and a whole row of its blocks is gone, it
   * can only be read as long as each of them has a single color.
   */
  const ways: Record<string, [name: string, picture: Sharp, rows: number, pack: (picture: Sharp) => Sharp][]> = {
    JPG: [
      ['letters.jpg', withLetters, 13, baseline], ['letters-from-rough-to-fine.jpg', withLetters, 7, progressive],
      ['bars.jpg', withBars, 12, baseline], ['bars-right-below.jpg', withBars, 8, baseline], ['bars-from-rough-to-fine.jpg', withBars, 12, progressive],
    ],
    WebP: [['letters.webp', withLetters, 13, webp], ['bars.webp', withBars, 12, webp]],
  };
  for (const format of formatsIn(browserName).filter((format) => ways[format])) {
    const files: (TestFile & { isCut: boolean })[] = [];
    for (const [name, picture, rows, pack] of ways[format]!) {
      const whole = await pack(picture.clone()).toBuffer();
      const cut = Buffer.from(whole);
      say[format]!(cut, HEIGHT - rows);
      files.push({ name: `whole-${name}`, bytes: new Uint8Array(whole), isCut: false }, { name: `cut-${name}`, bytes: new Uint8Array(cut), isCut: true });
    }
    if (format === 'JPG') {
      const odd = await sheet.clone().extract({ left: 0, top: 0, width: WIDTH - 9, height: HEIGHT - 13 }).jpeg({ quality: 45 }).toBuffer();
      files.push({ name: 'odd.jpg', bytes: new Uint8Array(odd), isCut: false });
    }
    await open(page, site, format, files);
    const saved = await saveAll(page, site);
    expect(saved.map((file, index) => [files[index]!.name, hasEndOf(file, files[index]!)])).toEqual(files.map(({ name, isCut }) => [name, !isCut]));
  }
});

test('a photo that is turned by a note, or has a color profile, is seen as before', async ({ page, site, looks }) => {
  /** A color in each corner, and something busy in gray between them. A browser takes more room for that than these files do. */
  const paint: Paint = (x, y, width, height) => {
    if (Math.abs(y - height / 2) < 100) return `#${grain(x, y).slice(1, 3).repeat(3)}`;
    return (y < height / 2 ? ['#c03030', '#30a050'] : ['#3050c0', '#e0c040'])[x < width / 2 ? 0 : 1]!;
  };
  const [plain, ...files] = [{}, { orientation: 6 }, { displayP3: true }].map((about, index) => jpeg(`${index}.jpg`, 600, 800, paint, { quality: 0.1, ...about }));
  await open(page, site, 'JPG', [plain!, ...files]);
  const [same, ...others] = await saveAll(page, site);
  // With nothing of the kind in its file the photo is light enough to be taken as it is, and so would the others be.
  expect(isSame(same!, plain!)).toBe(true);
  for (const [index, saved] of others.entries()) {
    for (const y of [0, 550]) {
      const part = { x: 0, y, width: 600, height: 250 };
      expect((await looks.picture(saved)).part(part), saved.name).toLookLike((await looks.picture(files[index]!)).part(part), { within: 10, except: 0.02 });
    }
  }
});
