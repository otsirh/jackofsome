import { deflateSync } from 'node:zlib';
import sharp, { type Sharp } from 'sharp';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { barePicture, goesOn, squaresOfJpeg } from '../src/bare.ts';
import { bareJpeg, DATA } from '../src/jpeg.ts';
import { barePng, isSeenInPng } from '../src/png.ts';
import { bareWebp, cutWebp, wholeWebp } from '../src/webp.ts';
import { END, jpeg, join, noise, png, pngChunk, pngFrameHead, pngFrames, pngRemark, segment, u16, u32, webp, zeros, type JpegOptions } from './files.ts';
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
    expect(barePng(join(file, 'what was there before'))).toEqual(png({ size: 300 }));
    expect(barePng(png())).toEqual(png());
  });

  test('the colors that are only a hint go as well, and a list that the picture is made of stays', async () => {
    expect(barePng(png({ before: [pngChunk('PLTE', noise(30))] }))).toEqual(png());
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

describe('of a JPEG', () => {
  const bare = (options: JpegOptions) => bareJpeg(jpeg(options)) as Bytes;
  const frameAt = (bytes: Uint8Array) => bytes.findIndex((byte, at) => byte === 0xff && [0xc0, 0xc2].includes(bytes[at + 1]!));
  /** The size that it says it has. */
  const sizeOf = (bytes: Uint8Array) => {
    const [, , , , , high, low, left, right] = bytes.subarray(frameAt(bytes));
    return { width: (left! << 8) | right!, height: (high! << 8) | low! };
  };
  const withHeight = (bytes: Uint8Array, height: number) => {
    const at = frameAt(bytes) + 5;
    return join(bytes.subarray(0, at), u16(height), bytes.subarray(at + 2));
  };

  /** In front of this marker, where no decoder minds. */
  const withWord = (bytes: Uint8Array, marker: number) => {
    const at = bytes.findIndex((byte, at) => byte === 0xff && bytes[at + 1] === marker);
    return join(bytes.subarray(0, at), 'Anna', bytes.subarray(at));
  };

  test.each<[string, JpegOptions, { width: number; height: number }]>([
    ['as cameras store it', {}, { width: 80, height: 64 }],
    ['with restarts', { restart: 3 }, { width: 80, height: 64 }],
    ['colors in full', { sampling: [[1, 1], [1, 1], [1, 1]] }, { width: 72, height: 56 }],
    ['grey', { sampling: [[1, 1]] }, { width: 72, height: 56 }],
    ['a scan for each color', { scans: 'apart' }, { width: 72, height: 56 }],
    ['from rough to fine', { scans: 'progressive' }, { width: 72, height: 56 }],
    ['from rough to fine, with restarts', { scans: 'progressive', restart: 4 }, { width: 72, height: 56 }],
  ])('it is known where its squares end: %s', async (_, options, size) => {
    const squares = (await squaresOfJpeg(bare(options), signal))!;
    expect(sizeOf(squares.whole)).toEqual(size);
    // All of its steps are 4.
    expect(squares.within).toBeCloseTo(13.6);
  });

  test.each<[string, Uint8Array]>([
    ['more rows than it says', withHeight(bare({}), 20)],
    ['more rows than it says, from rough to fine', withHeight(bare({ scans: 'progressive' }), 20)],
    ['more rows than it says, and a restart in front of them', withHeight(bare({ width: 64, height: 64, sampling: [[1, 1]], restart: 8 }), 32)],
    ['a word behind the last block', join(bare({}).subarray(0, -2), 'Anna', END)],
    ['a word in front of a restart', withWord(bare({ restart: 3 }), 0xd1)],
    ['a second picture under the first', join(bare({}).subarray(0, -2), bare({ seed: 5 }).subarray(bare({ seed: 5 }).findLastIndex((byte, at, all) => byte === 0xff && all[at + 1] === DATA)))],
    ['a part that no browser knows', bare({ notes: [segment(0xf7, 'Anna')] })],
    ['inks for a press', bare({ sampling: [[1, 1], [1, 1], [1, 1], [1, 1]] })],
    ['no end', bare({}).subarray(0, -2)],
  ])('nothing is certain about one with %s', async (_, bytes) => {
    expect(await squaresOfJpeg(new Uint8Array(bytes), signal)).toBeNull();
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

describe('beyond an edge', () => {
  /** Rows of one color each, 32 pixels wide, or with this brightness for each pixel. */
  const rows = (count: number, brightness: (x: number, y: number) => number) =>
    Uint8ClampedArray.from({ length: count * 32 * 4 }, (_, at) => ((at & 3) === 3 ? 255 : brightness((at >> 2) % 32, Math.floor((at >> 2) / 32))));
  /** Letters of a few pixels, black on white. */
  const letters = (x: number, y: number) => (y > 0 && (x * 7 + y * 5) % 11 < 4 ? 0 : 255);

  test('the last row may go on, with the marks that packing leaves', () => {
    const edge = (x: number, y: number) => 100 + x * 4 + (y > 0 ? ((x * 5 + y * 3) % 7) - 3 : 0);
    for (const left of [0, 3, 7]) expect(goesOn(rows(16, edge), 32, left, 13)).toBe(true);
  });

  test('a square of which nothing is seen may be even as well', () => {
    const even = (_: number, y: number) => (y < 4 ? 200 : 40);
    expect(goesOn(rows(12, even), 32, 3, 13)).toBe(true);
    // But not one of which something is seen.
    expect(goesOn(rows(12, even), 32, 7, 13)).toBe(false);
  });

  test('nothing else may be there', () => {
    for (const left of [0, 3, 7]) expect(goesOn(rows(16, letters), 32, left, 30)).toBe(false);
    // Not even in a single square at the end.
    expect(goesOn(rows(9, (x, y) => (x > 24 ? letters(x, y) : 255)), 32, 0, 30)).toBe(false);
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
    expect(new Uint8Array(await picture.arrayBuffer())).toEqual(png());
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
    expect(await barePicture(file(), 'image/png', shown(), png().length - 1, signal)).toBeNull();
    expect(opened).not.toHaveBeenCalled();
    expect(await barePicture(file(), 'image/png', shown(), png().length, signal)).not.toBeNull();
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
