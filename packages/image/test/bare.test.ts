import { deflateSync } from 'node:zlib';
import sharp, { type Sharp } from 'sharp';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { barePicture, isSeenInJpeg } from '../src/bare.ts';
import { areFilledUp } from '../src/filledUp.ts';
import { bareJpeg, DATA, type Component, type Rows } from '../src/jpeg.ts';
import { barePng, isSeenInPng } from '../src/png.ts';
import type { OutputType } from '../src/scale.ts';
import { bareWebp, cutWebp, wholeWebp } from '../src/webp.ts';
import { END, jpeg, join, noise, png, pngAlone, pngChunk, pngFrameHead, pngFrames, pngRemark, segment, u16, u32, webp, zeros, type JpegOptions } from './files.ts';
import { pageIn } from './page.ts';

type Bytes = Uint8Array<ArrayBuffer>;
const { signal } = new AbortController();

describe('of a PNG', () => {
  /** The head says how many rows there are, whether that is true or not. */
  const withHead = (bytes: Uint8Array, height: number, about = [...bytes.subarray(24, 29)]) =>
    join(bytes.subarray(0, 8), pngChunk('IHDR', bytes.subarray(16, 20), u32(height), about), bytes.subarray(33));
  /** Colors that run into each other, as a program saves them. With `solid` for how solid each pixel is. */
  const saved = async (solid: (x: number, y: number) => number, save: (picture: Sharp) => Sharp = (picture) => picture.png({ adaptiveFiltering: true })): Promise<Bytes> => {
    const pixels = Uint8Array.from({ length: 60 * 40 * 4 }, (_, at) => {
      const [x, y] = [(at >> 2) % 60, Math.floor((at >> 2) / 60)];
      return [x * 4, y * 6, (x * y) & 255, solid(x, y)][at & 3]!;
    });
    return new Uint8Array(await save(sharp(pixels, { raw: { width: 60, height: 40, channels: 4 } })).toBuffer());
  };
  const isSeen = async (bytes: Bytes) => isSeenInPng(barePng(bytes) as Bytes);

  test('only the picture is left', () => {
    const notes = [pngRemark('Anna'), pngChunk('tIME', zeros(7)), pngChunk('eXIf', 'Sofia'), pngFrames(1), pngFrameHead()];
    const file = png({ size: 300, before: notes, after: [pngRemark('and Boris')] });
    expect(barePng(join(file, 'what was there before'))).toEqual(pngAlone(300));
    expect(barePng(png())).toEqual(pngAlone());
    expect(barePng(pngAlone())).toEqual(pngAlone());
    // This one takes as many bytes as what is said of the colors.
    expect(barePng(png({ before: [pngChunk('bKGD', [7])] }))).toEqual(pngAlone());
  });

  test('the colors that are only a hint go as well, and a list that the picture is made of stays', async () => {
    expect(barePng(png({ before: [pngChunk('PLTE', noise(30))] }))).toEqual(pngAlone());
    const listed = await saved(() => 255, (picture) => picture.png({ palette: true }));
    expect(new TextDecoder('latin1').decode(barePng(listed)!)).toContain('PLTE');
  });

  test.each([
    ['with more shades than a screen has', withHead(png(), 30, [16, 2, 0, 0, 0])],
    ['stored in several goes', withHead(png(), 30, [8, 2, 0, 0, 1])],
    ['with something in it that nobody can do without', png({ before: [pngChunk('NEWS', noise(9))] })],
    ['with a word in its end', join(png().subarray(0, -12), pngChunk('IEND', 'Anna'))],
    ['without an end', png().subarray(0, -12)],
    ['with a head in the middle', png({ before: [pngChunk('IHDR', zeros(13))] })],
  ])('nothing is taken from one %s', (_, file) => {
    expect(barePng(file)).toBeNull();
  });

  test('all of it can be seen, whichever way its rows are stored', async () => {
    expect(await isSeen(png())).toBe(true);
    expect(await isSeen(await saved(() => 255))).toBe(true);
    expect(await isSeen(await saved(() => 255, (picture) => picture.removeAlpha().greyscale().png()))).toBe(true);
    for (const colors of [2, 4, 16, 200]) expect(await isSeen(await saved(() => 255, (picture) => picture.png({ palette: true, colors })))).toBe(true);
    // Soft edges, and at most one color where there is nothing.
    expect(await isSeen(await saved((x) => 1 + x * 4))).toBe(true);
    expect(await isSeen(await saved((x, y) => (x === 7 && y === 9 ? 0 : 255)))).toBe(true);
  });

  test('not all of it can be seen if there are more rows than it says, or anything else behind them', async () => {
    for (const file of [png(), await saved(() => 255), await saved(() => 255, (picture) => picture.png({ palette: true }))]) {
      const height = new DataView(file.buffer).getUint32(20);
      expect(await isSeen(withHead(file, height - 1))).toBe(false);
      expect(await isSeen(withHead(file, height + 1))).toBe(false);
    }
    const rows = join(...Array.from({ length: 30 }, () => join([0], noise(120))));
    const file = (packed: Uint8Array) => join(png().subarray(0, 33), pngChunk('IDAT', packed), pngChunk('IEND'));
    expect(await isSeen(file(deflateSync(rows)))).toBe(true);
    expect(await isSeen(file(deflateSync(join(rows, 'Anna'))))).toBe(false);
    expect(await isSeen(file(join(deflateSync(rows), 'Anna')))).toBe(false);
    // There are only five ways to store a row, and behind a sixth one nothing is shown.
    rows[121 * 7] = 5;
    expect(await isSeen(file(deflateSync(rows)))).toBe(false);
  });

  test('nor if something was rubbed out and has kept its colors', async () => {
    expect(await isSeen(await saved((x, y) => (x > 20 && y > 10 ? 0 : 255)))).toBe(false);
    const gray = await saved((x) => (x > 20 ? 0 : 255), (picture) => picture.toColourspace('b-w').png());
    expect(gray[25]).toBe(4);
    expect(await isSeen(gray)).toBe(false);
  });

  test('nor if what says which color is not there says more than that', async () => {
    expect(await isSeen(png({ before: [pngChunk('tRNS', zeros(6))] }))).toBe(true);
    expect(await isSeen(png({ before: [pngChunk('tRNS', zeros(6), 'Anna')] }))).toBe(false);
    // Here each pixel says so itself.
    const file = await saved(() => 255);
    expect(await isSeen(join(file.subarray(0, 33), pngChunk('tRNS', 'Anna'), file.subarray(33)))).toBe(false);
  });

  test('a list of colors has one at most that is not there, and no longer a list than it can use', async () => {
    const listed = (colors: number, solid: number[]) => join(
      png().subarray(0, 8), pngChunk('IHDR', u32(8), u32(2), [2, 3, 0, 0, 0]), pngChunk('PLTE', noise(colors * 3)), pngChunk('tRNS', solid),
      pngChunk('IDAT', deflateSync(Uint8Array.from([0, 0x1b, 0x1b, 0, 0x1b, 0x1b]))), pngChunk('IEND'),
    );
    expect(await isSeen(listed(4, [0, 40, 255]))).toBe(true);
    expect(await isSeen(listed(4, [0, 40, 0]))).toBe(false);
    expect(await isSeen(listed(3, [255, 255, 255, 65, 110, 110, 97]))).toBe(false);
    expect(await isSeen(listed(5, [0]))).toBe(false);
  });
});

/** Where a JPEG says how high and how wide it is. */
const sizeAt = (bytes: Uint8Array) => bytes.findIndex((byte, at) => byte === 0xff && [0xc0, 0xc2].includes(bytes[at + 1]!)) + 5;
/** The same JPEG, which now says that it is smaller. That is how much of it a browser shows. */
const cutJpeg = (bytes: Uint8Array, width: number, height: number) => join(bytes.subarray(0, sizeAt(bytes)), u16(height), u16(width), bytes.subarray(sizeAt(bytes) + 4));

describe('of a JPEG', () => {
  /** Of noise, and its sides end where its blocks do. */
  const bare = (options: JpegOptions) => bareJpeg(jpeg({ width: 64, height: 64, ...options })) as Bytes;

  /** In front of this marker, where no decoder minds. */
  const withWord = (bytes: Uint8Array, marker: number) => {
    const at = bytes.findIndex((byte, at) => byte === 0xff && bytes[at + 1] === marker);
    return join(bytes.subarray(0, at), 'Anna', bytes.subarray(at));
  };

  test.each<[string, JpegOptions]>([
    ['as cameras store it', {}],
    ['with restarts', { restart: 3 }],
    ['colors in full', { sampling: [[1, 1], [1, 1], [1, 1]] }],
    ['grey', { sampling: [[1, 1]] }],
    ['a scan for each color', { scans: 'apart' }],
    ['from rough to fine', { scans: 'progressive' }],
    ['from rough to fine, with restarts', { scans: 'progressive', restart: 4 }],
  ])('all of it can be seen: %s', async (_, options) => {
    expect(await isSeenInJpeg(bare(options), signal)).toBe(true);
  });

  test.each<[string, Uint8Array]>([
    ['more rows than it says', cutJpeg(bare({}), 64, 32)],
    ['more rows than it says, from rough to fine', cutJpeg(bare({ scans: 'progressive' }), 64, 32)],
    ['more rows than it says, and a restart in front of them', cutJpeg(bare({ sampling: [[1, 1]], restart: 8 }), 64, 32)],
    ['a word behind the last block', join(bare({}).subarray(0, -2), 'Anna', END)],
    ['a word in front of a restart', withWord(bare({ restart: 3 }), 0xd1)],
    ['a second picture under the first', join(bare({}).subarray(0, -2), bare({ seed: 5 }).subarray(bare({ seed: 5 }).findLastIndex((byte, at, all) => byte === 0xff && all[at + 1] === DATA)))],
    ['two lists of steps in place of one', bare({ notes: [segment(0xdb, [0], noise(64))] })],
    ['a part that no browser knows', bare({ notes: [segment(0xf7, 'Anna')] })],
    ['inks for a press', bare({ sampling: [[1, 1], [1, 1], [1, 1], [1, 1]] })],
    ['no end', bare({}).subarray(0, -2)],
  ])('nothing is certain about one with %s', async (_, bytes) => {
    expect(await isSeenInJpeg(new Uint8Array(bytes), signal)).toBe(false);
  });
});

describe('of a WebP', () => {
  const lossy = (length = 31) => join(zeros(3), [0x9d, 0x01, 0x2a], [70, 0x40], [50, 0x80], noise(length));

  test('only the picture is left', () => {
    for (const length of [30, 31]) {
      const file = webp(['VP8X', zeros(10)], ['ICCP', noise(21)], ['VP8 ', lossy(length)], ['EXIF', join('Anna')], ['XMP ', join('Sofia')]);
      expect(bareWebp(join(file, 'what was there before'))).toEqual(webp(['VP8 ', lossy(length)]));
    }
    const lossless = join([0x2f], u32(0), noise(20));
    expect(bareWebp(webp(['VP8X', zeros(10)], ['VP8L', lossless], ['EXIF', join('Anna')]))).toEqual(webp(['VP8L', lossless]));
  });

  test('nothing is taken from one that moves, can be seen through, or ends too soon', () => {
    expect(bareWebp(webp(['VP8X', zeros(10)], ['ANIM', zeros(6)], ['ANMF', lossy()]))).toBeNull();
    expect(bareWebp(webp(['VP8X', zeros(10)], ['ALPH', noise(9)], ['VP8 ', lossy()]))).toBeNull();
    expect(bareWebp(webp(['VP8L', join([0x2f, 0, 0, 0, 0x10], noise(20))]))).toBeNull();
    expect(bareWebp(webp(['VP8 ', lossy()]).subarray(0, -4))).toBeNull();
  });

  test('its squares end at a multiple of 16, and some bytes less are as many less in its length', () => {
    const file = webp(['VP8 ', lossy(40)]);
    const sides = (bytes: Uint8Array | null) => [...bytes!.subarray(26, 30)];
    expect(sides(wholeWebp(file))).toEqual([80, 0, 64, 0]);
    expect(sides(wholeWebp(file, 1))).toEqual([80, 0, 80, 0]);
    expect(wholeWebp(webp(['VP8L', noise(30)]))).toBeNull();
    expect(cutWebp(file)).toEqual(webp(['VP8 ', lossy(32)]));
  });
});

type Color = [red: number, green: number, blue: number];
/** Both sides end where a JPEG and a WebP begin another square. */
const [WIDTH, HEIGHT] = [160, 96];
const painted = (paint: (x: number, y: number) => Color) =>
  sharp(Uint8Array.from({ length: WIDTH * HEIGHT * 3 }, (_, at) => paint(Math.floor(at / 3) % WIDTH, Math.floor(at / 3 / WIDTH))[at % 3]!), { raw: { width: WIDTH, height: HEIGHT, channels: 3 } });
const GRAIN = noise(WIDTH * HEIGHT);
/** Like a photo: many colors that go over into each other softly, and a grain that makes each pixel brighter or darker. */
const grain = painted((x, y) => [0, 1, 2].map((channel) => 128 + 60 * Math.sin((x + y * channel) / 30) + GRAIN[y * WIDTH + x]! / 4 - 32) as Color);
/** Letters of 5 by 7 pixels, down to the last row and the last column. `within` says where on the paper there are any. */
const letters = (ink: Color, paper: Color = [255, 255, 255], within = (_x: number, _y: number) => true) => painted((x, y) => {
  const letter = (Math.floor(x / 6) * 7 + (y >> 3) * 5) % 26;
  const isInk = x % 6 < 5 && y % 8 > 0 && GRAIN[letter * 40 + (y % 8) * 5 + (x % 6)]! < 90;
  return isInk && within(x, y) ? ink : paper;
});
/** A bar code from this row on. Or from this column on, and then its bars lie. */
const bars = (from: number, isLying = false, { wide = 2, ink = [0, 0, 0] as Color, paper = [255, 255, 255] as Color } = {}) => painted((x, y) => {
  const [along, into] = isLying ? [y, x] : [x, y];
  return into >= from && GRAIN[Math.floor(along / wide)]! < 128 ? ink : paper;
});
const pale = (shade: number): Color => [shade, shade, shade];
const packed = async (picture: Sharp) => new Uint8Array(await picture.toBuffer());

describe('beyond the edges of a JPEG', () => {
  const isSeen = async (bytes: Uint8Array) => isSeenInJpeg(bareJpeg(bytes) as Bytes, signal);

  test.each<[string, pack: (picture: Sharp) => Sharp, pictures?: Sharp[]]>([
    ['roughly', (picture) => picture.jpeg({ quality: 30 })],
    ['finely', (picture) => picture.jpeg({ quality: 90 })],
    ['with its colors in full', (picture) => picture.jpeg({ quality: 60, chromaSubsampling: '4:4:4' })],
    ['in gray', (picture) => picture.greyscale().jpeg({ quality: 60 })],
    ['from rough to fine', (picture) => picture.jpeg({ quality: 60, progressive: true })],
    // This one makes the white around letters brighter than white.
    ['with few shadows around its letters', (picture) => picture.jpeg({ quality: 75, overshootDeringing: true })],
    // This one leaves out some of what there was. Of letters that the edge cuts it may be so much that nothing is certain.
    ['in as few bytes as it can', (picture) => picture.jpeg({ quality: 85, mozjpeg: true }), [grain]],
  ])('there is nothing if a program saved it %s, whatever its size', async (_, pack, pictures = [grain, letters([0, 0, 0])]) => {
    for (let less = 1; less < 16; less++) {
      const size = { width: WIDTH - less, height: HEIGHT - ((less * 7) % 16) };
      for (const [at, picture] of pictures.entries()) {
        const file = await packed(pack(picture.clone().extract({ left: 0, top: 0, ...size })));
        expect(await isSeen(file), `number ${at}, ${size.width} by ${size.height}`).toBe(true);
      }
    }
  });

  test('there is nothing either if a program goes on with the last pixels in all of the last blocks', async () => {
    for (let less = 1; less < 16; less++) {
      const size = { width: WIDTH - less, height: HEIGHT - ((less * 7) % 16) };
      const filled = grain.clone().extract({ left: 0, top: 0, ...size }).extend({ right: less, bottom: HEIGHT - size.height, extendWith: 'copy' });
      for (const quality of [30, 60, 85]) {
        const file = cutJpeg(await packed(filled.clone().jpeg({ quality })), size.width, size.height);
        expect(await isSeen(file), `${size.width} by ${size.height}, quality ${quality}`).toBe(true);
      }
    }
  });

  // They begin where a block does of which nothing is seen, so in there every row is the same, or every column.
  test.each<[string, isLying: boolean, cut: number]>([
    ['below it', false, 12],
    ['to the right of it', true, 12],
    ['below it, if a block ends there', false, 8],
    ['to the right of it, if a block ends there', true, 8],
  ])('a bar code is noticed %s', async (_, isLying, cut) => {
    const from = (isLying ? WIDTH : HEIGHT) - 8;
    for (const [what, picture] of Object.entries({
      black: bars(from, isLying).jpeg({ quality: 85 }),
      // A program that goes from rough to fine stores no more than a color for such a block.
      'from rough to fine': bars(from, isLying, { wide: 8 }).jpeg({ quality: 85, progressive: true }),
      yellow: bars(from, isLying, { ink: [255, 255, 0] }).jpeg({ quality: 30 }),
      'as bright as the paper': bars(from, isLying, { ink: [220, 160, 178], paper: pale(180) }).jpeg({ quality: 85 }),
      'black and white on gray': painted((x, y) => pale((isLying ? x : y) < from ? 128 : (isLying ? y : x) % 2 ? 28 : 228)).jpeg({ quality: 85 }),
      'pale on gray': bars(from, isLying, { ink: pale(152), paper: pale(180) }).jpeg({ quality: 30 }),
      'pale on white': bars(from, isLying, { ink: pale(243) }).jpeg({ quality: 30 }),
    })) {
      const whole = await packed(picture);
      expect(await isSeen(whole), what).toBe(true);
      expect(await isSeen(cutJpeg(whole, WIDTH - (isLying ? cut : 0), HEIGHT - (isLying ? 0 : cut))), what).toBe(false);
    }
  });

  test.each<[string, ink: Color, paper: Color | undefined, width: number, height: number, within?: (x: number, y: number) => boolean]>([
    ['below it', [0, 0, 0], undefined, WIDTH, HEIGHT - 14],
    ['to the right of it', pale(0xee), undefined, WIDTH - 14, HEIGHT],
    ['in a single corner', pale(0xcc), undefined, WIDTH - 11, HEIGHT - 11, (x, y) => x >= WIDTH - 11 && y >= HEIGHT - 11],
    ['in blocks of which nothing is seen', pale(0xdd), undefined, WIDTH, HEIGHT - 8, (_, y) => y >= HEIGHT - 8],
    ['in a single row', pale(0x99), undefined, WIDTH, HEIGHT - 1, (_, y) => y >= HEIGHT - 1],
    ['so pale that hardly anything of them is stored', pale(0xf6), undefined, WIDTH, HEIGHT - 14],
    // They are as bright as the paper.
    ['in another color alone', [220, 160, 178], [180, 180, 180], WIDTH, HEIGHT - 14],
  ])('letters are noticed %s', async (_, ink, paper, width, height, within) => {
    const whole = await packed(letters(ink, paper, within).jpeg({ quality: 75 }));
    expect(await isSeen(whole)).toBe(true);
    expect(await isSeen(cutJpeg(whole, width, height))).toBe(false);
  });

  test('what is stored was there: a program may leave something out, and never adds to it', () => {
    const ONE = { across: 1, down: 1 };
    /** How many of the 63 waves may stand alone in a block of which so much is seen, each of them a single step high. */
    const passing = (height: number, seen: Rows) => {
      const component: Component = { id: 1, inUnit: ONE, alone: ONE, all: ONE, seen, steps: 0, firsts: new Int32Array(1), untold: zeros(64), known: null };
      const alone = Array.from({ length: 63 }, (_, wave) => Int32Array.from({ length: 64 }, (_, at) => (at === wave + 1 ? height : 0)));
      return alone.filter((values) => [...areFilledUp(component, new Map([[0, values]]), zeros(64).fill(10))].every(Boolean)).length;
    };
    for (const height of [1, -1]) {
      expect(passing(height, { across: 8, down: 1 })).toBe(7);
      expect(passing(height, { across: 1, down: 8 })).toBe(7);
      expect(passing(height, { across: 1, down: 1 })).toBe(0);
    }
  });
});

describe('the picture of a file', () => {
  /** Pictures that were opened and not closed again. */
  let open: number;
  const bitmap = (color = [10, 20, 30, 255], size = { width: 40, height: 30 }) => {
    open++;
    return { ...size, rows: Array<number[]>(size.height).fill(color), close: () => void open-- };
  };
  const shown = (color?: number[], size?: { width: number; height: number }) => bitmap(color, size) as unknown as ImageBitmap;
  const file = () => new File([png({ before: [pngRemark('Anna')] })], 'photo.png');
  const opened = vi.fn(async () => bitmap());
  beforeEach(() => {
    open = 0;
    opened.mockClear();
    pageIn((drawn) => drawn);
    vi.stubGlobal('createImageBitmap', opened);
  });
  afterEach(() => void vi.unstubAllGlobals());

  test('is what is stored there, and nothing else of the file', async () => {
    const picture = (await barePicture(file(), 'image/png', shown(), Infinity, signal))!;
    expect(picture.type).toBe('image/png');
    expect(new Uint8Array(await picture.arrayBuffer())).toEqual(pngAlone());
    expect(open).toBe(1);
  });

  test('is left alone if it looks different without the notes', async () => {
    expect(await barePicture(file(), 'image/png', shown([10, 20, 34, 255]), Infinity, signal)).toBeNull();
    expect(await barePicture(file(), 'image/png', shown(undefined, { width: 30, height: 40 }), Infinity, signal)).toBeNull();
    expect(open).toBe(2);
    // So little some browsers change by themselves.
    expect(await barePicture(file(), 'image/png', shown([13, 17, 30, 255]), Infinity, signal)).not.toBeNull();
  });

  test('is not even opened if it takes more bytes than asked for', async () => {
    expect(await barePicture(file(), 'image/png', shown(), pngAlone().length - 1, signal)).toBeNull();
    expect(opened).not.toHaveBeenCalled();
    expect(await barePicture(file(), 'image/png', shown(), pngAlone().length, signal)).not.toBeNull();
  });

  test('is not handed over if the browser does not open it, or has no room for it', async () => {
    opened.mockRejectedValueOnce(new Error('This is no picture'));
    expect(await barePicture(file(), 'image/png', shown(), Infinity, signal)).toBeNull();
    pageIn((drawn) => drawn, 100);
    expect(await barePicture(file(), 'image/png', shown(), Infinity, signal)).toBeNull();
  });

  test('is given up at once when nobody wants it any more', async () => {
    const stop = new AbortController();
    opened.mockImplementationOnce(async () => {
      stop.abort();
      return bitmap();
    });
    const end = await barePicture(file(), 'image/png', shown(), Infinity, stop.signal).catch((error: unknown) => error);
    expect(end).toBe(stop.signal.reason);
    expect(open).toBe(1);
  });
});

describe('the picture of a file that was cut without being saved anew', () => {
  /** What a browser shows of it. */
  const openWithSharp = async (file: Blob) => {
    const { data, info: { width, height } } = await sharp(await file.arrayBuffer()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { width, height, data, close: () => {} } as unknown as ImageBitmap;
  };
  const pictureOf = async (bytes: Uint8Array, type: OutputType) => {
    const file = new File([new Uint8Array(bytes)], 'cut');
    const picture = await barePicture(file, type, await openWithSharp(file), Infinity, signal);
    return picture && new Uint8Array(await picture.arrayBuffer());
  };
  beforeEach(() => {
    pageIn((drawn) => drawn);
    vi.stubGlobal('createImageBitmap', openWithSharp);
  });
  afterEach(() => void vi.unstubAllGlobals());

  const cropWebp = (bytes: Uint8Array, width: number, height: number) => join(bytes.subarray(0, 26), u16(width).reverse(), u16(height).reverse(), bytes.subarray(30));
  const baseline = (picture: Sharp) => picture.jpeg({ quality: 75 });
  const progressive = (picture: Sharp) => picture.jpeg({ quality: 75, progressive: true });
  const webp = (picture: Sharp) => picture.webp({ quality: 90 });
  const paleLetters = [0xdd, 0xee, 0xf6].map((shade) => letters(pale(shade)));
  const standing = [bars(HEIGHT - 8), bars(HEIGHT - 8, false, { ink: [255, 255, 0] })];
  const lying = [bars(WIDTH - 8, true), bars(WIDTH - 8, true, { ink: [255, 255, 0] })];
  test.each<[string, OutputType, Sharp[], pack: (picture: Sharp) => Sharp, width: number, height: number]>([
    ['a JPEG with pale letters below its edge', 'image/jpeg', paleLetters, baseline, WIDTH, HEIGHT - 14],
    // This one has nothing there but the rest of its last blocks.
    ['a JPEG that goes from rough to fine with pale letters below its edge', 'image/jpeg', paleLetters, progressive, WIDTH, HEIGHT - 7],
    ['a JPEG with a bar code below its edge', 'image/jpeg', standing, baseline, WIDTH, HEIGHT - 12],
    ['a JPEG with a bar code beside its edge', 'image/jpeg', lying, baseline, WIDTH - 12, HEIGHT],
    ['a JPEG that goes from rough to fine with a bar code below its edge', 'image/jpeg', [bars(HEIGHT - 8, false, { wide: 8 })], progressive, WIDTH, HEIGHT - 12],
    ['a WebP with pale letters below its edge', 'image/webp', paleLetters, webp, WIDTH, HEIGHT - 14],
    ['a WebP with pale letters beside its edge', 'image/webp', paleLetters, webp, WIDTH - 14, HEIGHT],
    ['a WebP with a bar code below its edge', 'image/webp', standing, webp, WIDTH, HEIGHT - 12],
    ['a WebP with a bar code beside its edge', 'image/webp', lying, webp, WIDTH - 12, HEIGHT],
  ])('is not taken out of %s', async (_, type, pictures, pack, width, height) => {
    for (const [at, picture] of pictures.entries()) {
      const whole = await packed(pack(picture.clone()));
      expect(await pictureOf(whole, type), `number ${at}, whole`).toEqual(whole);
      expect(await pictureOf((type === 'image/webp' ? cropWebp : cutJpeg)(whole, width, height), type), `number ${at}, cut`).toBeNull();
    }
  });

  test('is taken out of any other, also if its sides end anywhere', async () => {
    const size = { left: 0, top: 0, width: WIDTH - 9, height: HEIGHT - 13 };
    const rough = await packed(grain.clone().extract(size).jpeg({ quality: 30 }));
    expect(await pictureOf(rough, 'image/jpeg')).toEqual(rough);
    // Of a WebP only if there is an even margin.
    const sheet = await packed(letters(pale(0), undefined, (x, y) => x < WIDTH - 20 && y < HEIGHT - 20).extract(size).webp({ quality: 30 }));
    expect(await pictureOf(sheet, 'image/webp')).toEqual(sheet);
  });
});
