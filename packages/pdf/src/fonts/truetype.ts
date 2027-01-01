import type { Box } from '../copy/geometry.ts';
import { around } from './around.ts';
import { codeOnMac } from './encodings.ts';

/** How a letter is put together from others: what the bits in front of each of them say (OpenType, "glyf"). */
const [WORDS, SCALE, MORE, TWO_SCALES, FOUR_SCALES, PROGRAM] = [0x1, 0x8, 0x20, 0x40, 0x80, 0x100];

/** One letter as it is in the font file. */
interface Glyph {
  bytes: Uint8Array;
  /** Where the numbers of the letters stand that it is put together from. */
  parts: number[];
  contours: number;
  points: number;
  /** How long the program is that fits it to the dots of a screen. */
  program: number;
}

/** The places of the codes in the two tables that readers look them up in: as one byte, and as a sign of a font that has signs of its own. */
const OWN_SIGNS = 0xf000;

/**
 * A font with TrueType outlines. Whatever is not as it has to be ends in an error, and the font is then left alone.
 */
export class TrueType {
  readonly count: number;
  private readonly tables = new Map<string, DataView>();
  private readonly isLong: boolean;

  constructor(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    for (let index = 0; index < view.getUint16(4); index++) {
      const at = 12 + index * 16;
      const [from, length] = [view.getUint32(at + 8), view.getUint32(at + 12)];
      const tag = String.fromCharCode(...bytes.subarray(at, at + 4));
      // The last table of some fonts says that it is longer than what is there.
      this.tables.set(tag, new DataView(bytes.buffer, bytes.byteOffset + from, Math.min(length, bytes.length - from)));
    }
    this.count = this.tables.get('maxp')?.getUint16(4) ?? 0;
    this.isLong = this.tables.get('head')?.getInt16(50) !== 0;
  }

  /** The outlines of PostScript that some files of this kind have in place of those of TrueType. */
  get compact(): Uint8Array {
    const { buffer, byteOffset, byteLength } = this.table('CFF ');
    return new Uint8Array(buffer, byteOffset, byteLength);
  }

  /** How many of its own units there are to the size of a letter. */
  get units(): number {
    return this.table('head').getUint16(18);
  }

  private table(tag: string): DataView {
    const table = this.tables.get(tag);
    if (!table) throw new Error(`This font has no ${tag}`);
    return table;
  }

  /** What a letter looks like. Without any bytes there is nothing to see. */
  private glyph(id: number): Glyph {
    const [glyf, loca] = [this.table('glyf'), this.table('loca')];
    const place = (index: number) => (this.isLong ? loca.getUint32(index * 4) : loca.getUint16(index * 2) * 2);
    const [from, to] = [place(id), Math.min(place(id + 1), glyf.byteLength)];
    const bytes = new Uint8Array(glyf.buffer, glyf.byteOffset + from, Math.max(0, to - from)).slice();
    if (bytes.length === 0) return { bytes, parts: [], contours: 0, points: 0, program: 0 };

    const view = new DataView(bytes.buffer);
    const contours = view.getInt16(0);
    if (contours >= 0) {
      const end = 10 + contours * 2;
      return { bytes, parts: [], contours, points: contours > 0 ? view.getUint16(end - 2) + 1 : 0, program: view.getUint16(end) };
    }
    const parts: number[] = [];
    let at = 10;
    for (let bits = MORE; bits & MORE;) {
      bits = view.getUint16(at);
      parts.push(at + 2);
      at += 4 + (bits & WORDS ? 4 : 2) + (bits & SCALE ? 2 : bits & TWO_SCALES ? 4 : bits & FOUR_SCALES ? 8 : 0);
      if (!(bits & MORE) && bits & PROGRAM) return { bytes, parts, contours, points: 0, program: view.getUint16(at) };
    }
    return { bytes, parts, contours, points: 0, program: 0 };
  }

  /** How large all letters are together, in thousandths, and how large they are without the one for what is not there. */
  boxes(): Box[] {
    const own = Array.from({ length: this.count }, (_, id) => this.glyph(id).bytes).map((bytes) => (bytes.length === 0 ? undefined : boxOf(bytes)));
    return [own, own.slice(1)].map((boxes) => around(boxes).map((side) => (side * 1000) / this.units) as unknown as Box);
  }

  /** Whether there is anything to see of a letter. */
  isEmpty(id: number): boolean {
    return this.glyph(id).bytes.length === 0;
  }

  /** How far it is to the next letter, and how far this one begins from its left end. */
  private metrics(id: number): [advance: number, left: number] {
    const [hmtx, full] = [this.table('hmtx'), this.table('hhea').getUint16(34)];
    // At the end of the table only the second number is there, for all the letters that are as wide as the last one before them.
    return id < full ? [hmtx.getUint16(id * 4), hmtx.getInt16(id * 4 + 2)] : [hmtx.getUint16(full * 4 - 4), hmtx.getInt16(full * 2 + id * 2)];
  }

  /**
   * A font with these letters and no others, in this order, from number 1 on. Behind them come those that some of them are
   * put together from. `codes` are the bytes that stand for them, if the font is to say so itself, and `names` what they are
   * called. Number 0 is what readers show for a letter that is not there. It is empty here, unless `hasMissing`.
   *
   * All that the font says of its letters as a whole is counted anew: how large they are, how wide the widest is and how many
   * points the one with the most has. And of what programs add to a font only that comes along which draws the letters.
   */
  with(
    ids: number[], { codes, names, hasMissing = false }: { codes?: number[]; names?: (string | undefined)[]; hasMissing?: boolean } = {},
  ): { bytes: Uint8Array; box: Box } {
    const all = [0, ...ids];
    const places = new Map<number, number>();
    for (const [place, id] of all.entries()) if (place > 0 && !places.has(id)) places.set(id, place);
    const glyphs: Glyph[] = [];
    // The list gets longer on the way.
    for (const [place, id] of all.entries()) {
      const glyph = place === 0 && !hasMissing ? { bytes: new Uint8Array(), parts: [], contours: 0, points: 0, program: 0 } : this.glyph(id);
      const view = new DataView(glyph.bytes.buffer);
      for (const at of glyph.parts) {
        const part = view.getUint16(at);
        if (!places.has(part)) places.set(part, all.push(part) - 1);
        view.setUint16(at, places.get(part)!);
      }
      glyphs.push(glyph);
    }

    const locations = new DataView(new ArrayBuffer((glyphs.length + 1) * 4));
    const metrics = new DataView(new ArrayBuffer(glyphs.length * 4));
    let size = 0;
    const own = glyphs.map(({ bytes }) => (bytes.length === 0 ? undefined : boxOf(bytes)));
    const box = around(own);
    let [widest, left, right, farthest] = [0, Infinity, Infinity, -Infinity];
    for (const [place, { bytes }] of glyphs.entries()) {
      const isBlank = place === 0 && !hasMissing;
      const [advance, start] = isBlank ? [0, 0] : this.metrics(all[place]!);
      metrics.setUint16(place * 4, advance);
      metrics.setInt16(place * 4 + 2, start);
      widest = Math.max(widest, advance);
      const limits = own[place];
      if (limits) {
        const extent = start + limits[2] - limits[0];
        [left, right, farthest] = [Math.min(left, start), Math.min(right, advance - extent), Math.max(farthest, extent)];
      }
      size += (bytes.length + 3) & ~3;
      locations.setUint32((place + 1) * 4, size);
    }
    const isBlank = farthest === -Infinity;

    // Where there is nothing but spaces, some readers look for a table in vain that has nothing in it.
    const outlines = new Uint8Array(size || 4);
    for (const [place, { bytes }] of glyphs.entries()) outlines.set(bytes, locations.getUint32(place * 4));

    const head = copyOf(this.table('head'), 54);
    // The sum over the whole file comes last. When the font was made or changed is nobody's business.
    for (let at = 20; at < 36; at += 4) head.setUint32(at, 0);
    head.setUint32(8, 0);
    for (const [side, value] of box.entries()) head.setInt16(36 + side * 2, value);
    head.setInt16(50, 1);
    const hhea = copyOf(this.table('hhea'), 36);
    hhea.setUint16(10, widest);
    for (const [index, value] of [left, right, farthest].entries()) hhea.setInt16(12 + index * 2, isBlank ? 0 : value);
    hhea.setUint16(34, glyphs.length);
    const maxp = copyOf(this.table('maxp'), 32);
    const [contours, points, depth] = this.together(glyphs);
    const isWhole = ({ parts }: Glyph) => parts.length === 0;
    const most = (of: (glyph: Glyph, place: number) => number) => glyphs.reduce((sum, glyph, place) => Math.max(sum, of(glyph, place)), 0);
    const counts = {
      4: glyphs.length,
      6: most((glyph) => glyph.points), 8: most((glyph) => Math.max(0, glyph.contours)),
      10: most((glyph, place) => (isWhole(glyph) ? 0 : points[place]!)), 12: most((glyph, place) => (isWhole(glyph) ? 0 : contours[place]!)),
      26: most(({ program }) => program), 28: most(({ parts }) => parts.length), 30: most((_, place) => depth[place]!),
    };
    for (const [at, count] of Object.entries(counts)) maxp.setUint16(Number(at), count);

    const tables = new Map<string, DataView>([['glyf', viewOf(outlines)], ['head', head], ['hhea', hhea], ['hmtx', metrics], ['loca', locations], ['maxp', maxp]]);
    if (codes) tables.set('cmap', lookupTable(codes));
    if (names && this.hasNames) tables.set('post', namesTable(glyphs.map((_, place) => names[place - 1])));
    // The programs that all letters share, and what they measure with. They are the same for any letters.
    for (const tag of ['cvt ', 'fpgm', 'prep']) if (this.tables.has(tag)) tables.set(tag, this.table(tag));
    return { bytes: inFile(tables), box: box.map((side) => (side * 1000) / this.units) as unknown as Box };
  }

  /** How many contours and points each letter comes to with all that it is put together from, and over how many steps. */
  private together(glyphs: Glyph[]): [contours: number[], points: number[], depth: number[]] {
    const [contours, points, depth]: [number[], number[], number[]] = [[], [], []];
    const count = (place: number, steps: number): void => {
      if (depth[place] !== undefined) return;
      if (steps > 20) throw new Error('A letter is put together from itself');
      const { bytes, parts, ...own } = glyphs[place]!;
      const view = new DataView(bytes.buffer);
      const [sums, deepest] = [[Math.max(0, own.contours), own.points] as [number, number], [0]];
      for (const at of parts) {
        const part = view.getUint16(at);
        count(part, steps + 1);
        sums[0] += contours[part]!;
        sums[1] += points[part]!;
        deepest.push(depth[part]! + 1);
      }
      [contours[place], points[place], depth[place]] = [...sums, Math.max(...deepest)];
    };
    for (let place = 0; place < glyphs.length; place++) count(place, 0);
    return [contours, points, depth];
  }

  /**
   * Which letter a font with one byte for each has for a code, as pdf.js finds it. `letterOf` gives the character that a code
   * stands for, if the document has an encoding for the font. Undefined for a code that the font has no letter for.
   */
  lookUp({ isSymbolic, letterOf }: { isSymbolic: boolean; letterOf?: (code: number) => string | undefined }): (code: number) => number | undefined {
    const [platform, encoding, codes] = this.lookup(isSymbolic, letterOf !== undefined);
    const byLetter = letterOf && !isSymbolic && ((platform === 3 && encoding === 1) || (platform === 1 && encoding === 0));
    return (code) => {
      const letter = byLetter ? letterOf(code) : undefined;
      const found = byLetter ? codes.get((platform === 1 ? codeOnMac(letter) : letter?.codePointAt(0)) ?? -1)
        : ((platform === 3 && encoding === 0 ? codes.get(OWN_SIGNS + code) : undefined) ?? codes.get(code));
      if (found !== undefined && !(platform === 0 && this.hasNames)) return found;
      if (letterOf && this.hasNames) throw new Error('This letter would have to be looked up by its name');
      return code === 0 && !this.isEmpty(0) ? 0 : found;
    };
  }

  /** Whether the font has names for its letters. */
  private get hasNames(): boolean {
    const post = this.tables.get('post');
    return post !== undefined && post.byteLength >= 4 && post.getUint32(0) === 0x20000;
  }

  /** The table of this font that pdf.js looks codes up in, if it has several. */
  private lookup(isSymbolic: boolean, hasEncoding: boolean): [platform: number, encoding: number, codes: Map<number, number>] {
    const cmap = this.tables.get('cmap');
    let chosen: [platform: number, encoding: number, at: number] | undefined;
    for (let index = 0; cmap && index < cmap.getUint16(2); index++) {
      const at = 4 + index * 8;
      const [platform, encoding] = [cmap.getUint16(at), cmap.getUint16(at + 2)];
      if (chosen?.[0] === platform && chosen[1] === encoding) continue;
      const isUnicode = platform === 3 && encoding === 1;
      const isOwn = isSymbolic && platform === 3 && encoding === 0;
      if ((platform === 0 && [0, 1, 3].includes(encoding)) || (platform === 1 && encoding === 0) || (isUnicode && (hasEncoding || !chosen)) || isOwn) {
        chosen = [platform, encoding, cmap.getUint32(at + 4)];
        if ((isUnicode && !isSymbolic) || (isOwn && !(index + 1 < cmap.getUint16(2) && cmap.getUint16(at + 8) < platform))) break;
      }
    }
    if (!cmap || !chosen) return [-1, -1, new Map()];
    const [platform, encoding, at] = chosen;
    return [platform, encoding, codesIn(new DataView(cmap.buffer, cmap.byteOffset + at, cmap.byteLength - at))];
  }
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
/** How large a letter is, as it says itself. */
const boxOf = (glyph: Uint8Array): Box => [2, 4, 6, 8].map((at) => viewOf(glyph).getInt16(at)) as unknown as Box;

function copyOf(table: DataView, length: number): DataView {
  if (table.byteLength < length) throw new Error('A table of this font is too short');
  return new DataView(table.buffer.slice(table.byteOffset, table.byteOffset + length));
}

/** Which number each code has in a table that they are looked up in. */
function codesIn(table: DataView): Map<number, number> {
  const codes = new Map<number, number>();
  const set = (code: number, id: number) => id !== 0 && codes.set(code, id);
  const format = table.getUint16(0);
  if (format === 0) {
    for (let code = 0; code < 256; code++) set(code, table.getUint8(6 + code));
  } else if (format === 6) {
    const [first, count] = [table.getUint16(6), table.getUint16(8)];
    for (let index = 0; index < count; index++) set(first + index, table.getUint16(10 + index * 2));
  } else if (format === 4) {
    const segments = table.getUint16(6) / 2;
    for (let index = 0; index < segments; index++) {
      const [end, start, delta, range] = [14, 16 + segments * 2, 16 + segments * 4, 16 + segments * 6].map((at) => at + index * 2) as [number, number, number, number];
      const offset = table.getUint16(range);
      for (let code = table.getUint16(start); code <= table.getUint16(end) && code < 0xffff; code++) {
        const id = offset === 0 ? code : table.getUint16(range + offset + (code - table.getUint16(start)) * 2);
        // A zero means that there is no letter, and nothing is added to it.
        set(code, offset !== 0 && id === 0 ? 0 : (id + table.getUint16(delta)) & 0xffff);
      }
    }
  } else if (format === 12) {
    for (let index = 0; index < table.getUint32(12); index++) {
      const at = 16 + index * 12;
      for (let code = table.getUint32(at); code <= Math.min(table.getUint32(at + 4), 0xffff); code++) set(code, table.getUint32(at + 8) + code - table.getUint32(at));
    }
  } else {
    throw new Error(`Codes cannot be looked up in a table of the kind ${format}`);
  }
  return codes;
}

/**
 * The table that readers look up the codes in: once as bytes, and once as signs of a font that has its own. Some readers
 * know only one of the two. The letter with the first code has number 1, and so on.
 */
function lookupTable(codes: number[]): DataView {
  const pairs = codes.map((code, index) => [code, index + 1] as const).sort(([one], [other]) => one - other);
  const [first, last] = [pairs[0]?.[0] ?? 0, pairs.at(-1)?.[0] ?? 0];
  /** What belongs together: codes one after the other, for letters one after the other. */
  const runs: { from: number; to: number; delta: number }[] = [];
  for (const [code, id] of pairs) {
    const run = runs.at(-1);
    const own = OWN_SIGNS + code;
    if (run && run.to === own - 1 && run.delta === id - own) run.to = own;
    else runs.push({ from: own, to: own, delta: id - own });
  }
  runs.push({ from: 0xffff, to: 0xffff, delta: 1 });
  const [asBytes, asSigns] = [10 + (last - first + 1) * 2, 16 + runs.length * 8];
  const table = new DataView(new ArrayBuffer(20 + asBytes + asSigns));
  const write = (at: number, ...values: number[]) => values.forEach((value, index) => table.setUint16(at + index * 2, value));
  write(0, 0, 2, 1, 0, 0, 20, 3, 0, 0, 20 + asBytes);
  write(20, 6, asBytes, 0, first, last - first + 1);
  for (const [code, id] of pairs) write(30 + (code - first) * 2, id);
  const at = 20 + asBytes;
  const step = 2 ** Math.floor(Math.log2(runs.length));
  write(at, 4, asSigns, 0, runs.length * 2, step * 2, Math.log2(step), (runs.length - step) * 2);
  for (const [index, { from, to, delta }] of runs.entries()) {
    write(at + 14 + index * 2, to);
    write(at + 16 + (runs.length + index) * 2, from);
    write(at + 16 + (2 * runs.length + index) * 2, delta & 0xffff);
  }
  return table;
}

/**
 * What the letters are called. macOS fits small letters to the dots of a screen by some of them, such as x and H, and finds
 * them by their names. Without these the edges would be a little lighter or darker than before.
 */
function namesTable(names: (string | undefined)[]): DataView {
  const known = names.filter((name) => name !== undefined);
  const table = new DataView(new ArrayBuffer(34 + names.length * 2 + known.reduce((sum, { length }) => sum + length + 1, 0)));
  table.setUint32(0, 0x20000);
  table.setUint16(32, names.length);
  // Smaller numbers stand for names that are not written out.
  for (const [place, name] of names.entries()) table.setUint16(34 + place * 2, name === undefined ? 0 : 258 + known.indexOf(name));
  let at = 34 + names.length * 2;
  for (const name of known) for (const byte of [name.length, ...Array.from(name, (letter) => letter.charCodeAt(0))]) table.setUint8(at++, byte);
  return table;
}

/** The tables as a font file: a list of them, and then one after another. */
function inFile(tables: ReadonlyMap<string, DataView>): Uint8Array {
  const sorted = [...tables].sort(([one], [other]) => (one < other ? -1 : 1));
  const start = 12 + sorted.length * 16;
  const padded = (length: number) => (length + 3) & ~3;
  const file = new Uint8Array(sorted.reduce((sum, [, { byteLength }]) => sum + padded(byteLength), start));
  const view = viewOf(file);
  const step = 2 ** Math.floor(Math.log2(sorted.length));
  view.setUint32(0, 0x10000);
  for (const [index, value] of [sorted.length, step * 16, Math.log2(step), (sorted.length - step) * 16].entries()) view.setUint16(4 + index * 2, value);
  const sumOf = (from: number, to: number) => {
    let sum = 0;
    for (let at = from; at < to; at += 4) sum = (sum + view.getUint32(at)) >>> 0;
    return sum;
  };
  let at = start;
  let head = 0;
  for (const [index, [tag, { buffer, byteOffset, byteLength }]] of sorted.entries()) {
    file.set(new Uint8Array(buffer, byteOffset, byteLength), at);
    const entry = 12 + index * 16;
    for (let letter = 0; letter < 4; letter++) file[entry + letter] = tag.charCodeAt(letter);
    for (const [place, value] of [sumOf(at, at + padded(byteLength)), at, byteLength].entries()) view.setUint32(entry + 4 + place * 4, value);
    if (tag === 'head') head = at;
    at += padded(byteLength);
  }
  view.setUint32(head + 8, (0xb1b0afba - sumOf(0, file.length)) >>> 0);
  return file;
}
