import { ASCENT, DESCENT, MARK_GRID, MARK_PATHS } from './text.ts';

/*
 * Check marks, crosses, boxes and arrows as characters of a text. The fonts here lack most of them, and those
 * that have them are far larger than a few signs are worth. So the signs are drawn here, the way the marks of
 * the tool are, and made into a small font of their own. The screen, the measuring and the file need to know no
 * more about it than about any other font, and in the file the signs can be found and copied.
 */

const BOX = 'M4 4 L20 4 L20 20 L4 20 L4 4';
const ARROW = 'M3 12 L21 12 M14 5 L21 12 L14 19';
const DOUBLE = 'M3 9 L18 9 M3 15 L18 15 M14 5 L21 12 L14 19';
const BOTH_WAYS = 'M6 9 L18 9 M6 15 L18 15 M14 5 L21 12 L14 19 M10 5 L3 12 L10 19';
const TIP = 'M4 4 L21 12 L4 20 L9 12';

/** Signs with their lines, the thickness of the lines, and how far they are turned, in eighths. Lines with a Z are filled. */
const SIGNS: [signs: string, path: string, pen: number, turn?: number][] = [
  ['✓', MARK_PATHS.check, 2.2],
  ['✔', MARK_PATHS.check, 4],
  ['✕✗', MARK_PATHS.cross, 2.2],
  ['✖✘', MARK_PATHS.cross, 4],
  ['☐', BOX, 1.5],
  ['☑', `${BOX} M8 12.5 L11 15.5 L16 8.5`, 1.5],
  ['☒', `${BOX} M8 8 L16 16 M16 8 L8 16`, 1.5],
  ['↘', ARROW, 1.5, 1], ['↙', ARROW, 1.5, 3], ['↖', ARROW, 1.5, 5], ['↗', ARROW, 1.5, 7],
  ['➔➜➡', ARROW, 3.5], ['⬇', ARROW, 3.5, 2], ['⬅', ARROW, 3.5, 4], ['⬆', ARROW, 3.5, 6],
  ['⇒', DOUBLE, 1.5], ['⇓', DOUBLE, 1.5, 2], ['⇐', DOUBLE, 1.5, 4], ['⇑', DOUBLE, 1.5, 6],
  ['⇔', BOTH_WAYS, 1.5], ['⇕', BOTH_WAYS, 1.5, 2],
  ['➢', `${TIP} L4 4 M9 12 L21 12 L4 20 Z`, 1.2],
  ['➤', `${TIP} Z`, 0],
  ['◆', 'M12 3 L21 12 L12 21 L3 12 Z', 0],
  ['❖', 'M12 2 L16 6 L12 10 L8 6 Z M18 8 L22 12 L18 16 L14 12 Z M12 14 L16 18 L12 22 L8 18 Z M6 8 L10 12 L6 16 L2 12 Z', 0],
];

const NAME = 'JackofsomeMarks';
const EM = 1000;
/** One step of the grid in units of the font, and the height on the grid at which letters stand: a box is as high as a capital one. */
const STEP = 40;
const GROUND = 20.8;
const WIDTH = MARK_GRID * STEP;

type Point = [x: number, y: number];

/** The outlines of a sign. All go round the same way, so that there is ink where two of them overlap. */
function outlines(path: string, pen: number, turn = 0): Point[][] {
  const [cos, sin] = [Math.cos((turn * Math.PI) / 4), Math.sin((turn * Math.PI) / 4)];
  const middle = MARK_GRID / 2;
  return path.split('M').slice(1).flatMap((line) => {
    const points = line.split('L').map((pair): Point => {
      const [x, y] = pair.trim().split(' ').map((value) => Number(value) - middle) as Point;
      return [middle + x * cos - y * sin, middle + x * sin + y * cos];
    });
    return line.includes('Z') ? [points] : points.slice(1).map((end, index) => stroke(points[index]!, end, pen / 2));
  });
}

/** A straight line drawn with a round pen. */
function stroke(start: Point, end: Point, radius: number): Point[] {
  const along = Math.atan2(end[1] - start[1], end[0] - start[0]);
  const halfRound = ([x, y]: Point, from: number) => Array.from({ length: 7 }, (_, step): Point => {
    const angle = from + (step * Math.PI) / 6;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  });
  return [...halfRound(end, along - Math.PI / 2), ...halfRound(start, along + Math.PI / 2)];
}

// From here on, the numbers are in the order of the OpenType specification: https://learn.microsoft.com/typography/opentype/spec

export const u16 = (...values: number[]) => values.flatMap((value) => [(value >> 8) & 255, value & 255]);
const u32 = (...values: number[]) => values.flatMap((value) => u16(value / 0x10000, value));
const letters = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
const zeros = (count: number) => Array<number>(count).fill(0);
export const padded = (bytes: number[]) => [...bytes, ...zeros(-bytes.length & 3)];
const sum = (bytes: number[]) => bytes.reduce((total, byte, index) => (total + byte * 256 ** (3 - (index & 3))) % 2 ** 32, 0);

function glyph(contours: Point[][]): number[] {
  const points = contours.flat();
  const xs = points.map(([x]) => Math.round(x * STEP));
  const ys = points.map(([, y]) => Math.round((GROUND - y) * STEP));
  const steps = (values: number[]) => values.map((value, index) => value - (values[index - 1] ?? 0));
  let last = -1;
  return padded([
    ...u16(contours.length, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)),
    ...u16(...contours.map((contour) => (last += contour.length)), 0),
    ...points.map(() => 1), ...u16(...steps(xs), ...steps(ys)),
  ]);
}

/** The font, as the bytes of a TrueType file. */
export function marksFont(): Uint8Array<ArrayBuffer> {
  const signs = SIGNS
    .flatMap(([same, ...shape]) => [...same].map((sign) => ({ code: sign.codePointAt(0)!, glyph: glyph(outlines(...shape)) })))
    .sort((a, b) => a.code - b.code);
  // The first one is for characters that a font does not have. Those get another font here.
  const glyphs = [[], ...signs.map((sign) => sign.glyph)];
  const [ascent, descent] = [Math.round(ASCENT * EM), Math.round(-DESCENT * EM)];
  const names = [1, 2, 4, 6];
  let end = 0;

  const tables: [name: string, bytes: number[]][] = [
    ['OS/2', [
      ...u16(4, WIDTH, 400, 5), ...zeros(54),
      ...u16(64, signs[0]!.code, signs.at(-1)!.code, ascent, descent, 0, ascent, -descent), ...zeros(18),
    ]],
    ['cmap', [
      ...u16(0, 1, 3, 10), ...u32(12), ...u16(12, 0), ...u32(16 + signs.length * 12, 0, signs.length),
      ...signs.flatMap(({ code }, index) => u32(code, code, index + 1)),
    ]],
    ['glyf', glyphs.flat()],
    ['head', [
      ...u16(1, 0, 1, 0), ...u32(0, 0x5f0f3cf5), ...u16(3, EM), ...zeros(16), ...u16(0, descent, WIDTH, ascent, 0, 6, 2, 1, 0),
    ]],
    ['hhea', u16(1, 0, ascent, descent, 0, WIDTH, 0, 0, WIDTH, 1, 0, 0, 0, 0, 0, 0, 0, 1)],
    ['hmtx', [...u16(WIDTH), ...glyphs.flatMap((bytes) => [bytes[2] ?? 0, bytes[3] ?? 0])]],
    ['loca', u32(0, ...glyphs.map((bytes) => (end += bytes.length)))],
    ['maxp', u16(1, 0, glyphs.length, 200, 20, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)],
    ['name', [
      ...u16(0, names.length, 6 + names.length * 12), ...names.flatMap((name) => u16(3, 1, 0x409, name, NAME.length * 2, 0)),
      ...u16(...letters(NAME)),
    ]],
    ['post', [...u32(0x30000, 0), ...u16(-100, 50), ...zeros(20)]],
  ];

  let offset = 12 + tables.length * 16;
  const directory = tables.flatMap(([name, bytes]) => {
    const entry = [...letters(name), ...u32(sum(bytes), offset, bytes.length)];
    offset += padded(bytes).length;
    return entry;
  });
  return Uint8Array.from([...u32(0x10000), ...u16(tables.length, 128, 3, 32), ...directory, ...tables.flatMap(([, bytes]) => padded(bytes))]);
}
