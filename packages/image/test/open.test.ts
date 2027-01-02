import { LoadError } from '@jackofsome/kit';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { gone } from '../../kit/test/gone.ts';
import { heic } from '../../e2e/src/samples/pictures.ts';
import { decodeHeic } from '../src/heic.ts';
import { CutOffError, imageFailure, openImage } from '../src/open.ts';
import { bmp, box, dice, END, ftyp, gif, gifFrame, gifHead, heif, jpeg, join, noise, png, pngFrame, webp, zeros, type HeifOptions, type Item } from './files.ts';

afterEach(() => void vi.unstubAllGlobals());

/** The decoder of our own, for what the browser refuses. Neither can do anything with the made-up pictures in these files. */
vi.mock('../src/heic.ts', () => ({ decodeHeic: vi.fn(() => Promise.reject(new Error('libheif found no image in the file'))) }));

const BITMAP = { width: 1, height: 1 };

/** A browser that opens whatever it is handed, as Safari does: what is missing comes out black. Returns what it was handed. */
function trustingBrowser(): Blob[] {
  const handed: Blob[] = [];
  vi.stubGlobal('createImageBitmap', (file: Blob) => {
    handed.push(file);
    return Promise.resolve(BITMAP);
  });
  return handed;
}

/** One that refuses whatever it is handed. */
function strictBrowser(): DOMException {
  const refusal = new DOMException('The source image could not be decoded.', 'InvalidStateError');
  vi.stubGlobal('createImageBitmap', () => Promise.reject(refusal));
  return refusal;
}

const fileOf = (bytes: Uint8Array | string) => new Blob([bytes as BlobPart]);
const bytesOf = async (file: Blob) => new Uint8Array(await file.arrayBuffer());

async function expectCutOff(bytes: Uint8Array, about: string) {
  const handed = trustingBrowser();
  await expect(openImage(fileOf(bytes)), about).rejects.toThrow(CutOffError);
  expect(handed, about).toEqual([]);
}

/** Opened, and handed to the browser just as it came. */
async function expectOpened(bytes: Uint8Array, about: string) {
  const handed = trustingBrowser();
  const file = fileOf(bytes);
  await expect(openImage(file), about).resolves.toBe(BITMAP);
  expect(handed, about).toHaveLength(1);
  expect(handed[0], about).toBe(file);
}

/** Places from one byte to another: the first thousand, among them all where a file tells about itself, some of the others, picked at random, and the last. */
function places(from: number, to: number): number[] {
  const all = Array.from({ length: to - from }, (_, index) => from + index);
  const next = dice(from + to);
  const picked = Array.from({ length: 40 }, () => all[((next(1 << 16) << 8) + next(256)) % all.length]!);
  return [...all.slice(0, 1000), ...picked, to - 1];
}

/** Where this data ends in a file. */
function endOf(data: Uint8Array | string, bytes: Uint8Array): number {
  const text = (part: Uint8Array | string) => Buffer.from(part).toString('latin1');
  return text(bytes).indexOf(text(data)) + data.length;
}

const HEIC = ['heic', 'mif1', 'heic'];
const AVIF = ['avif', 'mif1', 'miaf'];
const piece = (id: number, how?: 'auxl' | 'thmb' | 'cdsc', to = 9): Item => ({ id, data: noise(400, id), refers: how && [{ how, to: [to] }] });
/** How a phone stores a photo: remarks, then the tiles that the main picture is put together from. */
const tiled = (more: Item[], options?: HeifOptions) => heif(HEIC, 9, [
  piece(10, 'cdsc'), piece(1), piece(2), piece(3), piece(4), { id: 9, data: noise(8), inside: true, refers: [{ how: 'dimg', to: [1, 2, 3, 4] }] }, ...more,
], options);
const small = piece(11, 'thmb');
const bright = { ...piece(12, 'auxl'), data: noise(500, 12) };
/** How see-through the picture is, in two tiles of its own. */
const seeThrough: Item[] = [piece(21), piece(22), { id: 20, data: noise(8, 20), inside: true, refers: [{ how: 'dimg', to: [21, 22] }, { how: 'auxl', to: [9] }] }];

/** Files of each kind, and the place up to which their picture is not whole. */
const KINDS: [string, Uint8Array, number][] = [
  ['JPEG', jpeg(), jpeg().length - END.length],
  ['progressive JPEG', jpeg({ scans: 'progressive' }), jpeg({ scans: 'progressive' }).length - END.length],
  // The packed data closes with a check sum of its own. After it come the one of the chunk, in four bytes, and the last chunk, in twelve.
  ['PNG in one piece', png({ size: 1e6 }), png({ size: 1e6 }).length - 16],
  ['PNG in many pieces', png({ size: 100 }), png({ size: 100 }).length - 16],
  // Its pixels are followed by a code that ends them, by a byte that ends the frame and by one that ends the file.
  ['GIF', gif(gifFrame()), gif(gifFrame()).length - 4],
  ['GIF whose codes do not start over', gif(gifFrame(1, { goOn: true })), gif(gifFrame(1, { goOn: true })).length - 4],
  ['BMP from the bottom up', bmp(), bmp().length - 1],
  ['BMP from the top down', bmp({ height: -20 }), bmp().length - 1],
  ['BMP of 16 colours', bmp({ width: 9, bits: 4 }), bmp({ width: 9, bits: 4 }).length - 3],
  ['BMP with colours laid out its own way', bmp({ bits: 32, packing: 3 }), bmp({ bits: 32, packing: 3 }).length],
  ['BMP with a heading of OS/2', bmp({ old: true }), bmp({ old: true }).length - 1],
  // The last two bytes may be spare. That is for the browser to tell, and it can.
  ['WebP', webp(['VP8 ', noise(1000)]), webp(['VP8 ', noise(1000)]).length - 2],
  ['WebP without loss', webp(['VP8L', noise(1001)]), webp(['VP8L', noise(1001)]).length - 3],
  ['see-through WebP', webp(['VP8X', noise(10)], ['ALPH', noise(301)], ['VP8 ', noise(1000)]), webp(['VP8X', noise(10)], ['ALPH', noise(301)], ['VP8 ', noise(1000)]).length - 2],
  ['HEIC in one piece', heif(HEIC, 1, [piece(1)]), heif(HEIC, 1, [piece(1)]).length],
  ['HEIC in tiles', tiled([small]), endOf(piece(4).data, tiled([small]))],
  ['HEIC in tiles, with long numbers', tiled([small], { wide: true }), endOf(piece(4).data, tiled([small], { wide: true }))],
  ['see-through HEIC', tiled([...seeThrough, small], { layers: ['urn:mpeg:hevc:2015:auxid:1'] }), endOf(piece(22).data, tiled([...seeThrough, small], { layers: ['urn:mpeg:hevc:2015:auxid:1'] }))],
  ['AVIF', heif(AVIF, 1, [piece(1)]), heif(AVIF, 1, [piece(1)]).length],
  ['see-through AVIF', heif(AVIF, 9, [piece(9), piece(2, 'auxl')], { layers: ['urn:mpeg:mpegB:cicp:systems:auxiliary:alpha'] }), heif(AVIF, 9, [piece(9), piece(2, 'auxl')], { layers: ['urn:mpeg:mpegB:cicp:systems:auxiliary:alpha'] }).length],
];

test.each(KINDS)('%s: whole, it goes to the browser as it came', (name, bytes) => expectOpened(bytes, name));

test.each(KINDS)('%s: cut off before its picture ends, it is not opened', async (_, bytes, until) => {
  for (const at of places(20, until)) await expectCutOff(bytes.subarray(0, at), `cut at ${at} of ${bytes.length}`);
});

// What a copy that stopped leaves on some systems: a file as long as it was to become, with nothing but zeros from some place on.
// In a BMP nothing tells that from a black part of the picture, and a blank WebP may well end in thousands of zeros.
test.each(KINDS.filter(([name]) => !/BMP|WebP/.test(name)))('%s: filled up with zeros, it is not opened either', async (_, bytes, until) => {
  // Up to twenty zeros may belong to the picture.
  for (const at of places(20, until - 20)) {
    await expectCutOff(join(bytes.subarray(0, at), zeros(bytes.length - at)), `zeros from ${at} of ${bytes.length}`);
  }
});

const still = gif(gifFrame());
const movingGif = gif(gifFrame(1), gifFrame(2));
const movingPng = png({ after: [pngFrame()] });
const movingWebp = webp(['VP8X', noise(10)], ['ANIM', noise(6)], ['ANMF', noise(500)], ['ANMF', noise(500, 2)]);
const film = join(ftyp('avis', 'msf1', 'avis'), box('mdat', noise(500)), box('moov', noise(80)));

describe('a file whose picture is whole is opened, whatever else is missing or stands after it', () => {
  test.each<[string, Uint8Array]>([
    ['a moving GIF cut off in a later frame', movingGif.subarray(0, gifHead().length + gifFrame(1).length + 200)],
    ['a moving GIF cut off between frames', movingGif.subarray(0, gifHead().length + gifFrame(1).length)],
    ['a moving PNG cut off in a later frame', movingPng.subarray(0, -200)],
    ['a moving WebP cut off in a later frame', movingWebp.subarray(0, -200)],
    ['a moving WebP cut off between frames', movingWebp.subarray(0, -508)],
    ['a PNG without its last chunk', png().subarray(0, -12)],
    ['a PNG without its last chunk and the check sum before it', png().subarray(0, -16)],
    ['a GIF without the byte that ends it', still.subarray(0, -1)],
    ['a GIF without the byte that ends its frame', still.subarray(0, -2)],
    ['a GIF with zeros in place of its end', join(still.subarray(0, -1), zeros(500))],
    ['a GIF with rubbish in place of its end', join(still.subarray(0, -1), [7], noise(500))],
    ['a GIF whose codes do not start over, with rubbish in place of its end', join(gif(gifFrame(1, { goOn: true })).subarray(0, -1), [7], noise(500))],
    ['a GIF with fewer rows than it says', gif(gifFrame(1, { rows: 90 }))],
    ['a GIF with fewer rows than it says, and without the byte that ends it', gif(gifFrame(1, { rows: 90 })).subarray(0, -1)],
    ['a BMP without the bytes that fill up its last row', bmp().subarray(0, -1)],
    ['a BMP packed in a way that hardly anyone uses', bmp({ width: 100, packing: 1 }).subarray(0, 500)],
    ['a WebP without its last two bytes', webp(['VP8 ', noise(1000)]).subarray(0, -2)],
    ['a HEIC cut off in the small copy', tiled([small]).subarray(0, -100)],
    ['a HEIC cut off in its second picture', tiled([piece(5), piece(6), { id: 8, data: noise(8), inside: true, refers: [{ how: 'dimg', to: [5, 6] }] }]).subarray(0, -500)],
    ['a HEIC whose picture is said to go on to the end of the file', heif(HEIC, 1, [{ ...piece(1), toTheEnd: true }])],
    ['a film', film],
    ['a JPEG with a second picture after it', join(jpeg(), jpeg({ seed: 2 }))],
    ['a JPEG with half of a short film after it', join(jpeg(), film.subarray(0, 300))],
    ...KINDS.map(([name, bytes]): [string, Uint8Array] => [`${name} with zeros after it`, join(bytes, zeros(5000))]),
  ])('%s', (name, bytes) => expectOpened(bytes, name));

  test('a HEIC cut off in the layer for bright screens, of which a browser hears nothing anyway', async () => {
    const handed = trustingBrowser();
    const name = 'urn:com:apple:photo:2020:aux:hdrgainmap';
    const file = fileOf(tiled([bright], { layers: [name] }).subarray(0, -100));
    await expect(openImage(file)).resolves.toBe(BITMAP);
    expect(handed).toHaveLength(1);
    expect([file, handed[0]!].map(({ size }) => size)).toEqual([file.size, file.size]);
    expect(await Promise.all([file, handed[0]!].map(async (one) => (await one.text()).includes(name)))).toEqual([true, false]);
  });
});

test('a JPEG that lacks only the marker of its end gets it, since without it some browsers lose the last rows or refuse', async () => {
  for (const scans of ['together', 'progressive'] as const) {
    const bytes = jpeg({ scans });
    for (const missing of [1, 2]) {
      const handed = trustingBrowser();
      await openImage(new Blob([bytes.subarray(0, -missing)], { type: 'image/jpeg' }));
      expect(await bytesOf(handed[0]!)).toEqual(bytes);
      expect(handed[0]!.type).toBe('image/jpeg');
    }
  }
});

test('when a browser refuses a file for what is missing after the picture, that is the reason given', async () => {
  for (const bytes of [png().subarray(0, -12), movingPng.subarray(0, -200), movingWebp.subarray(0, -200), webp(['VP8 ', noise(1000)]).subarray(0, -1), tiled([small]).subarray(0, -100)]) {
    strictBrowser();
    await expect(openImage(fileOf(bytes))).rejects.toThrow(CutOffError);
  }
});

test('when our own decoder has not arrived, that is the reason given, and not the file', async () => {
  const missing = new LoadError('offline', async () => {});
  // Whole, and without the end of a small copy that nobody asks for.
  for (const bytes of [tiled([small]), tiled([small]).subarray(0, -100)]) {
    strictBrowser();
    vi.mocked(decodeHeic).mockRejectedValueOnce(missing);
    await expect(openImage(fileOf(bytes))).rejects.toBe(missing);
  }
});

test('when it refuses anything else, that is passed on', async () => {
  const others = ['', 'this is no picture', 'BMW and Audi are in this list', '<!doctype html><p><svg xmlns="http://www.w3.org/2000/svg"/></p>', gzipSync('a'.repeat(2 ** 26 + 1)), join([0x49, 0x49, 42, 0], noise(100)), zeros(3000), png(), gif(gifFrame()), bmp()];
  for (const [index, content] of others.entries()) {
    const refusal = strictBrowser();
    await expect(openImage(fileOf(content)), `number ${index}`).rejects.toBe(refusal);
  }
});

/** A drawing with so many short names (`<!ENTITY>`), and what each stands for. */
const drawingWithNames = (many: number, standsFor: (before: string) => string) => Buffer.from(`<!DOCTYPE svg [<!ENTITY n0 "ha">${
  Array.from({ length: many }, (_, level) => `<!ENTITY n${level + 1} "${standsFor(`&n${level};`)}">`).join('')}]><svg><text>&n${many};</text></svg>`);

// What a browser has to read first is in `tools/resize/e2e/drawings.spec.ts`.
test('a drawing (SVG) may be refused before its text is there', async () => {
  const refused: [Uint8Array, string][] = [
    // Written in the letters of old Windows, and it does not say so.
    [Buffer.from('<svg><title>\xcf\xf0</title></svg>', 'latin1'), 'mistake'],
    [Buffer.from('<?xml version="1.0" encoding = "no-such"?><svg/>'), 'mistake'],
    // A small file that would fill all memory there is.
    [gzipSync(`<svg>${' '.repeat(2 ** 26)}</svg>`), 'endless'],
    // So would nine names, each of which stands for ten of the one before, where the browser does not stop by itself.
    [drawingWithNames(9, (before) => before.repeat(10)), 'endless'],
    [drawingWithNames(5000, (before) => before), 'endless'],
  ];
  for (const [content, reason] of refused) {
    const handed = trustingBrowser();
    const error: unknown = await openImage(fileOf(content)).then(() => 'opened', (error: unknown) => error);
    expect(imageFailure(error)).toBe(reason);
    expect(handed).toEqual([]);
  }
});

test('a file that cannot be read any more is not called a bad picture, whenever it went away', async () => {
  trustingBrowser();
  await expect(openImage(gone('photo.png'))).rejects.toMatchObject({ reason: 'unreadable' });

  // Between the look into it and the moment when the browser reads it for itself. That refuses it like a damaged one.
  const photo = new File([png() as BlobPart], 'photo.png');
  vi.stubGlobal('createImageBitmap', () => {
    Object.assign(photo, gone('photo.png'));
    return Promise.reject(new DOMException('', 'InvalidStateError'));
  });
  await expect(openImage(photo)).rejects.toMatchObject({ reason: 'unreadable' });
});

test('damage of any kind is no reason to fail in another way', async () => {
  const next = dice(11);
  for (const [name, bytes] of KINDS) {
    for (let count = 0; count < 60; count++) {
      const damaged = bytes.slice(0, next(3) === 0 ? 20 + next(bytes.length - 20) : undefined);
      for (let left = 1 + next(6); left > 0; left--) damaged[next(2) === 0 ? next(damaged.length) : next(400) % damaged.length] = next(256);
      trustingBrowser();
      const outcome = await openImage(fileOf(damaged)).catch((error: unknown) => error);
      expect(outcome === BITMAP || outcome instanceof CutOffError, `${name}: ${String(outcome)}`).toBe(true);
    }
  }
});

describe('what the browser shows in a page and does not open, or not as it should be', () => {
  const film = fileOf(join(ftyp('avis', 'msf1', 'miaf'), box('mdat', noise(500)), box('moov', noise(80))));
  const bright = heic('photo.heic', 64, 48, '#808080', { hdr: 'hlg' });
  /** One that shows pictures in a page, or does not, and opens only what it shows there. Returns what happens to the address of the file. */
  function pickyBrowser(shows: boolean) {
    strictBrowser();
    const refuse = createImageBitmap;
    const log: string[] = [];
    vi.stubGlobal('Image', class {
      src = '';
      decode = () => (log.push(`shows ${this.src}`), shows ? Promise.resolve() : Promise.reject(new DOMException('', 'EncodingError')));
    });
    vi.stubGlobal('createImageBitmap', (source: Blob | { src: string }) => ('src' in source ? (log.push(`opens ${source.src}`), Promise.resolve(BITMAP)) : refuse(source)));
    vi.spyOn(URL, 'createObjectURL').mockImplementation((file) => (file === film ? 'blob:film' : 'blob:another'));
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((address) => void log.push(`forgets ${address}`));
    return log;
  }
  afterEach(() => void vi.restoreAllMocks());

  test('a film in AVIF opens as the page shows it', async () => {
    const log = pickyBrowser(true);
    await expect(openImage(film)).resolves.toBe(BITMAP);
    expect(log).toEqual(['shows blob:film', 'opens blob:film', 'forgets blob:film']);
  });

  test('it does not open if the page cannot show it either', async () => {
    const log = pickyBrowser(false);
    await expect(openImage(film)).rejects.toMatchObject({ name: 'EncodingError' });
    expect(log).toEqual(['shows blob:film', 'forgets blob:film']);
  });

  test('a photo for HDR opens as the page shows it, or else with the decoder of our own', async () => {
    const log = pickyBrowser(true);
    await expect(openImage(fileOf(bright.bytes))).resolves.toBe(BITMAP);
    expect(log).toEqual(['shows blob:another', 'opens blob:another', 'forgets blob:another']);
    pickyBrowser(false);
    vi.mocked(decodeHeic).mockResolvedValueOnce(BITMAP as ImageBitmap);
    await expect(openImage(fileOf(bright.bytes))).resolves.toBe(BITMAP);
  });
});
