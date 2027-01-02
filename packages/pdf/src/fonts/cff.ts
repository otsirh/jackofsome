import type { Box } from '../copy/geometry.ts';
import { around } from './around.ts';
import { inCharstring, inOnePiece, together, type Outline, type Shared } from './charstring.ts';
import { STANDARD_NAMES, standardName } from './encodings.ts';

/** What a list of entries says: the numbers of each, and how they are written. */
type Entries = ReadonlyMap<number, { values: number[]; written: Uint8Array }>;

/** The entries that are needed here, by their numbers. Those with two bytes, of which the first is 12, are 1200 and more. */
const [BOX, CHARSET, ENCODING, LETTERS, PRIVATE, SUBRS, DEFAULT_WIDTH, NOMINAL_WIDTH] = [5, 15, 16, 17, 18, 19, 20, 21];
const [PAINT, KIND, MATRIX, COLLECTION, COUNT, FONTS, FONT_OF] = [1205, 1206, 1207, 1230, 1234, 1236, 1237];
/** What fits the letters to the dots of a screen: where their lines are to end, and how thick they are. */
const FITTING = [6, 7, 8, 9, 10, 11, 1209, 1210, 1211, 1212, 1213, 1214, 1217, 1218, 1219];

/** What belongs to some of the letters of a font: in a large one the Latin letters have other stems than the Chinese ones. */
interface Part {
  top: Entries;
  own: Entries;
  shared: Shared;
}

/** One letter of the new font. */
export interface Letter {
  /** Its number in this font. */
  id: number;
  /** What the new font knows it by, if it does by names. */
  name: string;
  /** And by numbers. */
  cid: number;
}

/**
 * A font with the outlines of PostScript, in the compact format (Adobe Technical Note 5176). Whatever is not as it has to be
 * ends in an error, and the font is then left alone.
 */
export class Cff {
  /** Whether its letters have numbers in a collection, and no names. */
  readonly hasNumbers: boolean;
  /** The name of each letter, or its number in the collection. The first one is what readers show for a letter that is not there. */
  readonly names: readonly string[];
  private readonly top: Entries;
  private readonly letters: Shared;
  private readonly ofAll: Shared;
  private readonly strings: Shared;
  private readonly parts: Part[];

  constructor(private readonly bytes: Uint8Array) {
    if (bytes[0] !== 1) throw new Error('This is another kind of font');
    const names = this.list(bytes[2]!);
    const tops = this.list(names.end);
    const strings = this.list(tops.end);
    this.strings = strings.items;
    this.ofAll = this.list(strings.end).items;
    this.top = entriesIn(tops.items[0]!);
    if (this.number(this.top, KIND, 2) !== 2) throw new Error('The letters of this font are drawn in the old way');
    if (this.number(this.top, PAINT, 0) !== 0) throw new Error('The letters of this font are only outlined');
    this.letters = this.list(this.number(this.top, LETTERS)).items;
    this.hasNumbers = this.top.has(COLLECTION);
    const parts = this.hasNumbers ? this.list(this.number(this.top, FONTS)).items.map(entriesIn) : [this.top];
    this.parts = parts.map((top) => {
      const [size, from] = top.get(PRIVATE)?.values ?? [0, 0];
      const own = entriesIn(bytes.subarray(from, from! + size!));
      return { top, own, shared: own.has(SUBRS) ? this.list(from! + this.number(own, SUBRS)).items : [] };
    });
    this.names = this.charset();
  }

  private number(entries: Entries, key: number, missing?: number): number {
    const value = entries.get(key)?.values[0] ?? missing;
    if (value === undefined) throw new Error(`This font does not say where its ${key} is`);
    return value;
  }

  /** So many bytes as one number. */
  private whole(at: number, size: number): number {
    if (at + size > this.bytes.length) throw new Error('This font is cut off');
    let value = 0;
    for (let index = 0; index < size; index++) value = value * 256 + this.bytes[at + index]!;
    return value;
  }

  /** Pieces one after the other, with a list ahead of them of where each one starts. */
  private list(at: number): { items: Uint8Array[]; end: number } {
    const count = this.whole(at, 2);
    if (count === 0) return { items: [], end: at + 2 };
    const size = this.bytes[at + 2]!;
    if (size > 4) throw new Error('A list of this font is damaged');
    const start = at + 2 + (count + 1) * size;
    const places = Array.from({ length: count + 1 }, (_, index) => start + this.whole(at + 3 + index * size, size));
    if (places.at(-1)! > this.bytes.length) throw new Error('This font is cut off');
    return { items: places.slice(0, -1).map((place, index) => this.bytes.subarray(place, places[index + 1])), end: places.at(-1)! };
  }

  private nameBy(number: number): string {
    if (number <= STANDARD_NAMES.length) return STANDARD_NAMES[number - 1] ?? '.notdef';
    const own = this.strings[number - 391];
    return own ? String.fromCharCode(...own) : `standard ${number}`;
  }

  private charset(): string[] {
    const at = this.number(this.top, CHARSET, 0);
    const said = (number: number) => (this.hasNumbers ? String(number) : this.nameBy(number));
    const { length } = this.letters;
    if (at === 0) return Array.from({ length }, (_, index) => said(index));
    if (at <= 2) throw new Error('This font has the small capitals and old figures of a list of its own');
    const names = [this.hasNumbers ? '0' : '.notdef'];
    const format = this.bytes[at]!;
    if (format > 2) throw new Error('The list of the letters of this font is damaged');
    for (let from = at + 1; names.length < length;) {
      const first = this.whole(from, 2);
      const more = format === 0 ? 0 : this.whole(from + 2, format);
      for (let index = 0; index <= more; index++) names.push(said(first + index));
      from += 2 + (format === 0 ? 0 : format);
    }
    return names.slice(0, length);
  }

  /** Which letter each code stands for by the font itself. */
  encoding(): Map<number, number> {
    const at = this.number(this.top, ENCODING, 0);
    const found = new Map<number, number>();
    if (at === 1) throw new Error('This font has small capitals and old figures');
    if (at === 0) {
      for (let code = 0; code < 256; code++) {
        const name = standardName(code);
        const id = name ? this.names.indexOf(name) : -1;
        if (id > 0) found.set(code, id);
      }
      return found;
    }
    const [format, count] = [this.bytes[at]!, this.whole(at + 1, 1)];
    let [from, id] = [at + 2, 1];
    for (let index = 0; index < count; index++) {
      if ((format & 0x7f) === 0) found.set(this.whole(from++, 1), id++);
      else {
        for (let more = 0; more <= this.whole(from + 1, 1); more++) found.set(this.whole(from, 1) + more, id++);
        from += 2;
      }
    }
    for (let more = format & 0x80 ? this.whole(from++, 1) : 0; more > 0; more--, from += 3) found.set(this.whole(from, 1), this.names.indexOf(this.nameBy(this.whole(from + 1, 2))));
    return found;
  }

  get count(): number {
    return this.letters.length;
  }

  private partOf(id: number): number {
    if (!this.hasNumbers) return 0;
    const at = this.number(this.top, FONT_OF);
    if (this.bytes[at] === 0) return this.whole(at + 1 + id, 1);
    if (this.bytes[at] !== 3) throw new Error('There is no telling which part of the font a letter belongs to');
    let part = 0;
    for (let index = 0; index < this.whole(at + 1, 2) && this.whole(at + 3 + index * 3, 2) <= id; index++) part = this.whole(at + 5 + index * 3, 1);
    return part;
  }

  /** How a letter is drawn, and all of its width. */
  private outline(id: number): Outline & { width: number } {
    const letter = this.letters[id];
    const part = this.parts[this.partOf(id)];
    if (!letter || !part) throw new Error('This font lacks a letter that it lists');
    const outline = inOnePiece(letter, part.shared, this.ofAll);
    const width = outline.width === undefined ? this.number(part.own, DEFAULT_WIDTH, 0) : this.number(part.own, NOMINAL_WIDTH, 0) + outline.width;
    return { ...outline, width };
  }

  /** Whether there is nothing to see of a letter. */
  isEmpty(id: number): boolean {
    const { box, parts } = this.outline(id);
    return !box && !parts;
  }

  /** How large all letters are together, in thousandths, and how large they are without the one for what is not there. */
  boxes(): Box[] {
    const own = this.letters.map((_, id) => this.outline(id).box);
    return [own, own.slice(1)].map((boxes) => this.inThousandths(around(boxes)));
  }

  private inThousandths(box: Box): Box {
    const scale = 1000 * (this.top.get(MATRIX)?.values[0] ?? (this.hasNumbers && this.parts[0]!.top.has(MATRIX) ? 1 : 0.001)) * (this.hasNumbers ? (this.parts[0]!.top.get(MATRIX)?.values[0] ?? 1) : 1);
    return box.map((side) => side * scale) as unknown as Box;
  }

  /**
   * A font with these letters and no others, in this order, from number 1 on. Number 0 is empty, unless `hasMissing`. `codes` are
   * the bytes that stand for them, if the font is to say so itself. Nothing is left in it that was made for, or counted over,
   * letters that are gone: what several of them shared, how large all of them are together, which width is the most frequent.
   */
  with(letters: Letter[], { title, codes, hasMissing = false }: { title: string; codes?: number[]; hasMissing?: boolean }): { bytes: Uint8Array; box: Box } {
    const all = [...letters];
    const boxes: (Box | undefined)[] = [];
    const parts: number[] = [];
    const drawn: { commands: Uint8Array; part: number }[] = [];
    const add = (id: number) => {
      const { commands, width, box: own, parts: pieces } = this.outline(id);
      boxes.push(own);
      const part = this.partOf(id);
      if (!parts.includes(part)) parts.push(part);
      drawn.push({ commands: together([...(width === 0 ? [] : [inCharstring(width)]), commands]), part: parts.indexOf(part) });
      // Readers look for the two that it is put together from by their names.
      for (const code of pieces ?? []) {
        const name = standardName(code);
        const piece = name ? this.names.indexOf(name) : -1;
        if (piece < 0 || this.hasNumbers) throw new Error('A part of this letter is not there');
        if (!all.some((letter) => letter.name === name)) all.push({ id: piece, name: name!, cid: 0 });
      }
    };
    if (hasMissing) add(0);
    else drawn.push({ commands: Uint8Array.of(14), part: 0 });
    // The list gets longer on the way.
    for (const { id } of all) add(id);
    if (parts.length === 0) parts.push(0);
    const box = around(boxes);

    const strings = new Map<string, number>();
    const numberOf = (name: string) => {
      const standard = STANDARD_NAMES.indexOf(name) + 1;
      if (standard > 0) return standard;
      if (!strings.has(name)) strings.set(name, 391 + strings.size);
      return strings.get(name)!;
    };
    const collection = this.hasNumbers ? [...this.top.get(COLLECTION)!.values.slice(0, 2).map((number) => numberOf(this.nameBy(number))), this.top.get(COLLECTION)!.values[2]!] : [];
    const charset = together([Uint8Array.of(0), ...all.map(({ name, cid }) => inBytes(this.hasNumbers ? cid : numberOf(name), 2))]);
    const encoding = codes ? Uint8Array.of(0, codes.length, ...codes) : new Uint8Array();
    const outlines = asList(drawn.map(({ commands }) => commands));
    const fontOf = this.hasNumbers ? Uint8Array.of(0, ...drawn.map(({ part }) => part)) : new Uint8Array();
    const privates = parts.map((part) => {
      const { own } = this.parts[part]!;
      return together(FITTING.flatMap((key) => (own.has(key) ? [own.get(key)!.written, keyOf(key)] : [])));
    });
    const limits = box.map((side, index) => (index < 2 ? Math.floor(side) : Math.ceil(side)));

    // Where things are is written at the front, and how long that is must not depend on it. So these numbers always take five bytes.
    const place = (at: number) => Uint8Array.of(29, at >> 24, at >> 16, at >> 8, at);
    const said = (entries: Entries, key: number) => (entries.has(key) ? [entries.get(key)!.written, keyOf(key)] : []);
    const write = (starts: { charset: number; encoding: number; outlines: number; fontOf: number; privates: number[]; fonts: number }) => {
      const where = (index: number) => [inEntry(privates[index]!.length), place(starts.privates[index]!), keyOf(PRIVATE)];
      const top = together([
        ...(this.hasNumbers ? [...collection.map(inEntry), keyOf(COLLECTION)] : []), ...said(this.top, MATRIX), ...limits.map(inEntry), keyOf(BOX),
        ...(this.hasNumbers ? [inEntry(Math.max(0, ...all.map(({ cid }) => cid)) + 1), keyOf(COUNT)] : []),
        place(starts.charset), keyOf(CHARSET), ...(codes ? [place(starts.encoding), keyOf(ENCODING)] : []), place(starts.outlines), keyOf(LETTERS),
        ...(this.hasNumbers ? [place(starts.fonts), keyOf(FONTS), place(starts.fontOf), keyOf(FONT_OF)] : where(0)),
      ]);
      const fonts = this.hasNumbers ? asList(parts.map((part, index) => together([...said(this.parts[part]!.top, MATRIX), ...where(index)]))) : new Uint8Array();
      const names = [...strings.keys()].map((name) => Uint8Array.from(name, (letter) => letter.charCodeAt(0)));
      const front = together([Uint8Array.of(1, 0, 4, 4), asList([Uint8Array.from(title, (letter) => letter.charCodeAt(0))]), asList([top]), asList(names), asList([])]);
      return [front, charset, encoding, outlines, fontOf, fonts, ...privates];
    };
    const sizes = write({ charset: 0, encoding: 0, outlines: 0, fontOf: 0, privates: privates.map(() => 0), fonts: 0 }).map(({ length }) => length);
    const places = sizes.map((_, index) => sizes.slice(0, index).reduce((sum, size) => sum + size, 0));
    const [, ofCharset, ofEncoding, ofOutlines, ofFontOf, ofFonts, ...ofPrivates] = places as [number, number, number, number, number, number, ...number[]];
    const bytes = together(write({ charset: ofCharset, encoding: ofEncoding, outlines: ofOutlines, fontOf: ofFontOf, fonts: ofFonts, privates: ofPrivates }));
    return { bytes, box: this.inThousandths(box) };
  }
}

/** What the entries of a list say. */
function entriesIn(bytes: Uint8Array): Entries {
  const entries = new Map<number, { values: number[]; written: Uint8Array }>();
  let values: number[] = [];
  let from = 0;
  for (let at = 0; at < bytes.length;) {
    const first = bytes[at]!;
    if (first <= 21) {
      const key = first === 12 ? 1200 + bytes[at + 1]! : first;
      entries.set(key, { values, written: bytes.subarray(from, at) });
      values = [];
      at += first === 12 ? 2 : 1;
      from = at;
    } else if (first === 30) {
      // Two signs in each byte, up to one that says that the number ends.
      let text = '';
      for (let ends = false; !ends && ++at < bytes.length;) {
        for (const sign of [bytes[at]! >> 4, bytes[at]! & 15]) {
          ends ||= sign === 15;
          if (!ends) text += ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', 'E', 'E-', '', '-'][sign]!;
        }
      }
      values.push(Number(text));
      at++;
    } else {
      const view = new DataView(bytes.buffer, bytes.byteOffset + at, bytes.length - at);
      const size = first === 28 ? 3 : first === 29 ? 5 : first < 247 ? 1 : 2;
      values.push(
        first === 28 ? view.getInt16(1) : first === 29 ? view.getInt32(1) : first < 247 ? first - 139
        : first < 251 ? (first - 247) * 256 + bytes[at + 1]! + 108 : -(first - 251) * 256 - bytes[at + 1]! - 108,
      );
      at += size;
    }
  }
  return entries;
}

const keyOf = (key: number): Uint8Array => (key >= 1200 ? Uint8Array.of(12, key - 1200) : Uint8Array.of(key));
const inBytes = (value: number, size: number): Uint8Array => Uint8Array.from({ length: size }, (_, index) => Math.floor(value / 256 ** (size - 1 - index)));
/** A whole number as it is written for an entry. */
const inEntry = (value: number): Uint8Array =>
  Math.abs(value) <= 107 ? Uint8Array.of(value + 139) : Math.abs(value) < 32768 ? Uint8Array.of(28, value >> 8, value) : Uint8Array.of(29, value >> 24, value >> 16, value >> 8, value);

function asList(items: readonly Uint8Array[]): Uint8Array {
  if (items.length === 0) return new Uint8Array(2);
  const starts = [1];
  for (const { length } of items) starts.push(starts.at(-1)! + length);
  return together([inBytes(items.length, 2), Uint8Array.of(4), ...starts.map((start) => inBytes(start, 4)), ...items]);
}
