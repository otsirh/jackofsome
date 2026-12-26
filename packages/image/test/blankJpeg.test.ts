import sharp from 'sharp';
import { describe, expect, test } from 'vitest';
import { blankJpeg, type Span } from '../src/blankJpeg.ts';
import { readPicture } from '../src/jpeg.ts';
import { dice, END, jpeg, join, noise, segment, u16, type JpegOptions } from './files.ts';

type Area = [left: number, top: number, right: number, bottom: number];
const [WIDTH, HEIGHT] = [150, 130];

/** Tells of these areas what can be seen in some rows. */
const seeing = (areas: Area[]) => (top: number, bottom: number, more: number): Span[] =>
  areas.filter((area) => area[1] < bottom + more && area[3] > top - more).map(([left, , right]) => [Math.max(0, left - more), Math.min(WIDTH, right + more)]);

function atOnce<Result>(steps: Generator<void, Result>): Result {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
const blanked = (bytes: Uint8Array, areas: Area[]) => atOnce(blankJpeg(bytes, WIDTH, HEIGHT, seeing(areas)));

/** With `toEqual`, a test that fails would take minutes to say what is different about thousands of bytes. */
const isSame = (one: Uint8Array, other: Uint8Array) => Buffer.compare(one, other) === 0;

/** The pixels in a row, or in a part of it, as the decoder makes them that most programs have. It does not let pass what is not quite right. */
async function read(bytes: Uint8Array): Promise<(row: number, from?: number, to?: number) => Buffer> {
  const { data, info: { width, channels } } = await sharp(bytes, { failOn: 'warning' }).raw().toBuffer({ resolveWithObject: true });
  return (row, from = 0, to = width) => data.subarray((row * width + from) * channels, (row * width + to) * channels);
}

const SHAPES: [string, JpegOptions][] = [
  ['as cameras store it', {}],
  ['colours at half the width', { sampling: [[2, 1], [1, 1], [1, 1]] }],
  ['colours in full', { sampling: [[1, 1], [1, 1], [1, 1]] }],
  ['colours at a quarter of the width', { sampling: [[4, 1], [1, 1], [1, 1]] }],
  ['colours at half the height', { sampling: [[1, 2], [1, 1], [1, 1]] }],
  ['grey', { sampling: [[1, 1]] }],
  ['grey that says it is sampled like a colour', { sampling: [[2, 2]] }],
  ['with inks for a press', { sampling: [[1, 1], [1, 1], [1, 1], [1, 1]] }],
  ['restarts', { restart: 3 }],
  ['a restart after every unit', { restart: 1 }],
  ['a scan for each colour', { scans: 'apart' }],
  ['a scan for each colour, with restarts', { scans: 'apart', restart: 5 }],
  ['progressive', { scans: 'progressive' }],
  ['progressive with restarts', { scans: 'progressive', restart: 4 }],
  ['progressive and grey', { scans: 'progressive', sampling: [[1, 1]] }],
  ['full of detail', { detail: 60 }],
  ['progressive and full of detail', { scans: 'progressive', detail: 60 }],
];

describe.each(SHAPES)('%s', (_, options) => {
  const shape = { width: WIDTH, height: HEIGHT, ...options };
  /** The seen pixels, one more all around, and one that a color is stored for: so far a block matters. */
  const more = 1 + Math.max(...(options.sampling ?? [[2, 2]]).flat());

  test('stays what it is where it can be seen, and what comes out does not depend on the rest', async () => {
    const next = dice(7);
    for (let round = 0; round < 6; round++) {
      const areas = Array.from({ length: 1 + next(2) }, (): Area => {
        const [left, top] = [next(WIDTH), next(HEIGHT)];
        return [left, top, left + 1 + next(WIDTH - left), top + 1 + next(HEIGHT - top)];
      });
      const isHidden = (left: number, top: number, right: number, bottom: number) =>
        areas.every((area) => right <= area[0] - more || left >= area[2] + more || bottom <= area[1] - more || top >= area[3] + more);
      const [bytes, other] = [jpeg({ ...shape, seed: round }), jpeg({ ...shape, seed: round, other: isHidden })];
      const out = blanked(bytes, areas)!;
      expect(isSame(out, blanked(other, areas)!)).toBe(true);
      const [before, after] = [await read(bytes), await read(out)];
      const changed = areas.flatMap(([left, top, right, bottom]) => {
        // One more on all sides: readers mix those next to an edge in when they make a picture smaller.
        const [from, to] = [Math.max(0, left - 1), Math.min(WIDTH, right + 1)];
        return Array.from({ length: HEIGHT }, (__, row) => row).filter((row) => row >= top - 1 && row <= bottom && !isSame(before(row, from, to), after(row, from, to)));
      });
      expect(changed).toEqual([]);
    }
  });
});

test('what cannot be seen has the color of the nearest block that can', async () => {
  // Every block is even, and has a gray of its own.
  const bytes = jpeg({ width: WIDTH, height: HEIGHT, sampling: [[1, 1]], detail: 0 });
  // Two parts with a gap between them, as of two pages with a deleted one in between.
  const [before, after] = [await read(bytes), await read(blanked(bytes, [[60, 20, 90, 30], [40, 100, 90, 110]])!)];
  const wrong: string[] = [];
  for (let row = 0; row < 16; row++) {
    // With a margin of two pixels, these are the blocks that can be seen.
    const [first, last, from, to] = row < 8 ? [2, 3, 7, 11] : [12, 13, 4, 11];
    for (let column = 0; column < 18; column++) {
      const nearest = before(Math.min(Math.max(row, first), last) * 8, Math.min(Math.max(column, from), to) * 8)[0]!;
      const block = Array.from({ length: 8 }, (_, inside) => [...after(row * 8 + inside, column * 8, column * 8 + 8)]).flat();
      if (block.some((gray) => gray !== nearest)) wrong.push(`${column}, ${row}`);
    }
  }
  expect(wrong).toEqual([]);
});

test('the blocks past an edge that only fill up the last units go with those at the edge: some readers mix their colors in', () => {
  const bytes = jpeg({ width: WIDTH, height: HEIGHT });
  const colors = ([left, top, right, bottom]: Area) => {
    const [before, after] = [bytes, blanked(bytes, [[left, top, right, bottom]])!].map((picture) => atOnce(readPicture(picture))!.components[0]!);
    // Of 20 blocks in a row one is past the edge, and of 18 rows one.
    return [...before!.firsts!].flatMap((first, at) => (first === after!.firsts![at] ? [`${at % 20},${Math.floor(at / 20)}`] : []));
  };
  const inTheCorner = colors([WIDTH - 1, HEIGHT - 1, WIDTH, HEIGHT]);
  expect(inTheCorner).toEqual(expect.arrayContaining(['18,16', '19,16', '18,17', '19,17']));
  // One pixel away from it, and three more with the margin, they are as hidden as the others.
  expect(colors([WIDTH - 5, HEIGHT - 5, WIDTH - 4, HEIGHT - 4])).not.toContain('19,17');
});

test('nothing at all is left if nothing can be seen', async () => {
  const pixels = await read(blanked(jpeg({ width: WIDTH, height: HEIGHT }), [])!);
  const even = Buffer.alloc(3 * WIDTH, pixels(0, 0, 1));
  expect(Array.from({ length: HEIGHT }, (_, row) => row).filter((row) => !isSame(pixels(row), even))).toEqual([]);
});

test('notes about the whole picture are left out, and those that say how its colors are stored are not', () => {
  const jfif = segment(0xe0, 'JFIF\0', [1, 1, 0], u16(1), u16(1), [0, 0]);
  const profile = segment(0xe2, 'ICC_PROFILE\0', [1, 1], noise(200));
  const adobe = segment(0xee, 'Adobe', u16(100), u16(0), u16(0), [1]);
  const exif = segment(0xe1, 'Exif\0\0', jpeg({ width: 16, height: 16 }));
  const shape = { width: WIDTH, height: HEIGHT };
  const areas: Area[] = [[0, 0, WIDTH, 40]];
  const [noted, bare] = [join(jpeg({ ...shape, notes: [jfif, exif, profile, adobe, segment(0xfe, 'Page 2')] }), noise(100)), jpeg({ ...shape, notes: [jfif, profile, adobe] })];
  const out = blanked(noted, areas)!;
  expect(isSame(out, blanked(bare, areas)!)).toBe(true);
  expect([jfif, profile, adobe].map((note) => Buffer.from(out).includes(note))).toEqual([true, true, true]);
});

describe('a picture is left alone', () => {
  const areas: Area[] = [[0, 0, WIDTH, 40]];
  const shape = { width: WIDTH, height: HEIGHT };
  const whole = jpeg(shape);
  /** Where the segment with this marker begins. */
  const placeOf = (bytes: Uint8Array, marker: number) => bytes.findIndex((byte, at) => byte === 0xff && bytes[at + 1] === marker);
  const apart = jpeg({ ...shape, scans: 'apart' });
  const lacking = apart.subarray(0, apart.lastIndexOf(0xda) - 1);

  test.each<[string, Uint8Array]>([
    ['if it is no JPEG', noise(5000)],
    ['if it is not all here', whole.subarray(0, -300)],
    ['if a scan is missing', lacking],
    ['if a scan is missing, and nobody would know from its end', join(lacking, END)],
    ['if it is of another size than its PDF says', jpeg({ width: WIDTH, height: HEIGHT + 1 })],
    ['if it does not say how high it is', (() => { const bytes = whole.slice(); bytes.set(u16(0), placeOf(bytes, 0xc0) + 5); return bytes; })()],
    ['if it is of a rare kind', (() => { const bytes = whole.slice(); bytes[placeOf(bytes, 0xc0) + 1] = 0xc9; return bytes; })()],
    ['if it has no codes', join(whole.subarray(0, placeOf(whole, 0xc4)), whole.subarray(placeOf(whole, 0xda)))],
    ['if there is no code for a block without anything in it', jpeg({ ...shape, toTheEnd: true })],
    ['if all of its colors have the same number', (() => {
      const bytes = jpeg({ ...shape, sampling: [[1, 1], [1, 1], [1, 1]] });
      for (const index of [0, 1, 2]) bytes[placeOf(bytes, 0xc0) + 10 + 3 * index] = bytes[placeOf(bytes, 0xda) + 5 + 2 * index] = 1;
      return bytes;
    })()],
    ['if it describes itself twice', (() => { const at = placeOf(whole, 0xc0); return join(whole.subarray(0, at), whole.subarray(at, at + 19), whole.subarray(at)); })()],
  ])('%s', (_, bytes) => {
    expect(blanked(whole, areas) === null).toBe(false);
    expect(blanked(bytes, areas) === null).toBe(true);
  });
});

test('a picture that only lacks the marker of its end is not left alone', () => {
  for (const scans of ['together', 'progressive'] as const) {
    const bytes = jpeg({ width: WIDTH, height: HEIGHT, scans });
    expect(isSame(blanked(bytes.subarray(0, -2), [[0, 0, WIDTH, 40]])!, blanked(bytes, [[0, 0, WIDTH, 40]])!)).toBe(true);
  }
});
