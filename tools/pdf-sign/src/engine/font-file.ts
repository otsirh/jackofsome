import { ASCENT, DESCENT } from './text.ts';

/*
 * Two small fonts are made here and not fetched: the signs of `marks.ts`, and the letters without a shape of `editor/cell-font.ts`.
 * The numbers are in the order of the OpenType specification: https://learn.microsoft.com/typography/opentype/spec
 */

export const u16 = (...values: number[]) => values.flatMap((value) => [(value >> 8) & 255, value & 255]);
const u32 = (...values: number[]) => values.flatMap((value) => u16(value / 0x10000, value));
export const letters = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
const zeros = (count: number) => Array<number>(count).fill(0);
export const padded = (bytes: number[]) => [...bytes, ...zeros(-bytes.length & 3)];
const sum = (bytes: number[]) => bytes.reduce((total, byte, index) => (total + byte * 256 ** (3 - (index & 3))) % 2 ** 32, 0);

export interface FontParts {
  name: string;
  /** How many units an em has. Every measure is in these. */
  em: number;
  /** The first one is for the characters that the font does not have. */
  glyphs: { shape: number[]; width: number }[];
  /** Runs of characters, in order, with the glyph that all of a run have. */
  runs: [first: number, last: number, glyph: number][];
  /** The table with what takes the place of what. */
  GSUB?: number[];
}

/** The font, as the bytes of a TrueType file. */
export function fontFile({ name, em, glyphs, runs, GSUB }: FontParts): Uint8Array<ArrayBuffer> {
  const [ascent, descent] = [Math.round(ASCENT * em), Math.round(-DESCENT * em)];
  const widest = Math.max(...glyphs.map(({ width }) => width));
  // Some of the tables have no place for a larger one.
  const width = Math.min(widest, 0x7fff);
  const names = [1, 2, 4, 6];
  let end = 0;

  const tables: [name: string, bytes: number[]][] = [
    ...(GSUB ? [['GSUB', GSUB] as [string, number[]]] : []),
    ['OS/2', [
      ...u16(4, width, 400, 5), ...zeros(54),
      ...u16(64, runs[0]![0], Math.min(runs.at(-1)![1], 0xffff), ascent, descent, 0, ascent, -descent), ...zeros(18),
    ]],
    // In number 13 all characters of a run have one glyph. Number 12 would count on, which is the same for runs of one, and
    // more programs know it.
    ['cmap', [
      ...u16(0, 1, 3, 10), ...u32(12), ...u16(runs.every(([first, last]) => first === last) ? 12 : 13, 0),
      ...u32(16 + runs.length * 12, 0, runs.length), ...runs.flatMap((run) => u32(...run)),
    ]],
    ['glyf', glyphs.flatMap(({ shape }) => shape)],
    ['head', [
      ...u16(1, 0, 1, 0), ...u32(0, 0x5f0f3cf5), ...u16(3, em), ...zeros(16), ...u16(0, descent, width, ascent, 0, 6, 2, 1, 0),
    ]],
    ['hhea', u16(1, 0, ascent, descent, 0, widest, 0, 0, width, 1, 0, 0, 0, 0, 0, 0, 0, glyphs.length)],
    ['hmtx', glyphs.flatMap(({ shape, width }) => [...u16(width), shape[2] ?? 0, shape[3] ?? 0])],
    ['loca', u32(0, ...glyphs.map(({ shape }) => (end += shape.length)))],
    ['maxp', u16(1, 0, glyphs.length, 200, 20, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)],
    ['name', [
      ...u16(0, names.length, 6 + names.length * 12), ...names.flatMap((id) => u16(3, 1, 0x409, id, name.length * 2, 0)),
      ...u16(...letters(name)),
    ]],
    ['post', [...u32(0x30000, 0), ...u16(-100, 50), ...zeros(20)]],
  ];

  let offset = 12 + tables.length * 16;
  const directory = tables.flatMap(([name, bytes]) => {
    const entry = [...letters(name), ...u32(sum(bytes), offset, bytes.length)];
    offset += padded(bytes).length;
    return entry;
  });
  const search = 16 * 2 ** Math.floor(Math.log2(tables.length));
  return Uint8Array.from([
    ...u32(0x10000), ...u16(tables.length, search, Math.log2(search / 16), tables.length * 16 - search), ...directory,
    ...tables.flatMap(([, bytes]) => padded(bytes)),
  ]);
}
