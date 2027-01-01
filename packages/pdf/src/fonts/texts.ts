import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFString, type PDFObject, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { Commands, isSpace, joined, nameOf, unpacked } from '../content.ts';
import { contentsOf, isPicture, notesOf, resourcesOf } from '../copy/drawn.ts';
import { allLooksOf, valuesOf, withParents } from '../copy/resources.ts';

const name = PDFName.of;
const [RESOURCES, FONT] = [name('Resources'), name('Font')];

/** A font, and what is written in it. */
export class Shown {
  /** The same font may be there several times, once for each page. */
  readonly fonts = new Set<PDFDict>();
  /** The codes of its letters, in the order in which they come up. */
  readonly codes = new Set<number>();
  /** Whether some text has its words set further apart. Readers then add that to the code 32, whatever letter it is. */
  isSpaced = false;
  /** Set if there may be more written in it than what was found, or if it is not sure that it is this font. */
  isUnsure = false;

  /** How many bytes there are to a letter. None if only a list says it that is not in the file. */
  constructor(readonly size: 1 | 2 | undefined) {}
}

/** What is set for the letters that come next. */
interface State {
  font?: Shown;
  isSpaced: boolean;
}

/** A text in a content, from its bracket to behind the other one, and its font. */
interface Place {
  from: number;
  to: number;
  font: Shown;
}

/**
 * Finds what pages write, and in which fonts: in their contents, in the drawings, patterns and masks there, in letters that are
 * drawings themselves, and in the looks of their notes and fields. It follows the commands as pdf.js does, which has shown the
 * pages.
 */
export class Texts {
  private readonly byFont = new Map<PDFDict, Shown>();
  private readonly byWords = new Map<string, Shown>();
  private readonly places = new Map<PDFRawStream, Map<number, Place>>();
  /** What was read already, and with what around it. All the pages may draw the same. */
  private readonly met = new Map<PDFObject, Set<string>>();
  /** What is being read: a drawing, the one in it, and so on. */
  private readonly open = new Set<PDFRawStream>();
  private readonly numbers = new Map<unknown, number>();

  /** `form` is the one that the fields on the pages belong to, if there are any. */
  constructor(private readonly form: PDFObject | undefined) {}

  get fonts(): Shown[] {
    return [...new Set(this.byFont.values())];
  }

  /** Takes in all that a page writes. */
  on(page: PDFPageLeaf): void {
    const own = resourcesOf(page);
    const lists = own ? [own] : [];
    const notes = notesOf(page);
    this.read(contentsOf(page), lists, [], { isSpaced: false });
    for (const look of notes.flatMap(allLooksOf)) if (look instanceof PDFRawStream && !isPicture(look)) this.draw(look, listsOn(look.dict), lists, { isSpaced: false });
    const fields = notes.filter((note) => note.lookup(name('Subtype')) === name('Widget'));
    if (fields.length === 0) return;
    // Whoever fills in a field may need any letter of the fonts that the form has for it, or that it has a list of itself.
    for (const field of [this.form, ...fields.flatMap(withParents)]) for (const list of field instanceof PDFDict ? listsOn(field, name('DR')) : []) this.giveUp(list);
    // pdf.js first looks for it in what the field looks like now.
    for (const field of fields) {
      const called = this.nameForTyping(field);
      for (const look of allLooksOf(field)) for (const list of look instanceof PDFRawStream ? listsOn(look.dict) : []) {
        const fonts = list.lookup(FONT);
        const font = called !== undefined && fonts instanceof PDFDict ? this.font(fonts.lookup(nameOf(called))) : undefined;
        if (font) font.isUnsure = true;
      }
    }
  }

  /** What the font is called that a text is set in which somebody types into this field. */
  private nameForTyping(field: PDFDict): string | undefined {
    const said = [...withParents(field), this.form].map((one) => (one instanceof PDFDict ? one.lookup(name('DA')) : undefined)).find(Boolean);
    const commands = new Commands(said instanceof PDFString || said instanceof PDFHexString ? said.asBytes() : new Uint8Array());
    let called: string | undefined;
    for (let command = commands.next(); command; command = commands.next()) if (command === 'Tf') called = commands.name;
    return called;
  }

  /** The font that this is, if it is one. Two that say the same are one font. */
  font(dict: PDFObject | undefined): Shown | undefined {
    if (!(dict instanceof PDFDict)) return undefined;
    let shown = this.byFont.get(dict);
    if (!shown) {
      const words = String(dict);
      shown = this.byWords.get(words) ?? new Shown(sizeOf(dict));
      this.byWords.set(words, shown);
      this.byFont.set(dict, shown);
      shown.fonts.add(dict);
      // The letters of some fonts are small drawings, and may have a text in them.
      // They begin with what is set for the text that they are in, and nobody asks here what that is.
      for (const letter of valuesOf(dict.lookup(name('CharProcs')))) if (letter instanceof PDFRawStream) this.draw(letter, listsOn(dict), [], { isSpaced: true });
    }
    return shown;
  }

  /** A number of its own for anything, to know it again by. */
  private numberOf(thing: unknown): number {
    if (!this.numbers.has(thing)) this.numbers.set(thing, this.numbers.size);
    return this.numbers.get(thing)!;
  }

  /** Something that is drawn with these lists. */
  private draw(drawing: PDFRawStream, lists: PDFDict[], around: PDFDict[], state: State): void {
    const key = [...lists, '', ...around, state.font, state.isSpaced].map((thing) => this.numberOf(thing)).join();
    const known = this.met.get(drawing) ?? new Set();
    // In a damaged file a drawing may lead to itself.
    if (known.has(key) || this.open.has(drawing)) return;
    this.met.set(drawing, known.add(key));
    this.open.add(drawing);
    this.read([drawing], lists, around, state);
    this.open.delete(drawing);
  }

  /** `around` is where some readers look for what is not in these lists. */
  private read(parts: PDFObject[], lists: PDFDict[], around: PDFDict[], start: State): void {
    let contents: Uint8Array[];
    try {
      contents = parts.map((part) => unpacked(part));
    } catch {
      for (const list of [...lists, ...around]) this.giveUp(list);
      return;
    }
    /** Where each part begins in all of it. */
    const starts = contents.map((_, index) => contents.slice(0, index).reduce((sum, { length }) => sum + length + 1, 0));
    const find = (kind: string, key: string): PDFObject | undefined => {
      const among = (all: PDFDict[]) => {
        for (const list of all) {
          const entries = list.lookup(name(kind));
          const found = entries instanceof PDFDict && entries.lookup(nameOf(key));
          if (found) return found;
        }
        return undefined;
      };
      const found = among(lists);
      const other = found ? undefined : among(around);
      // pdf.js does not look there, and others do. So nobody can say which letters it is that they show.
      if (other && kind === 'Font') this.giveUp(around[0]!.context.obj({ Font: { Font: other } }));
      return found;
    };

    let now: State = { ...start };
    const saved: State[] = [];
    /** A drawing with no list of its own has the one of what it is drawn in. */
    const inside = (drawing: PDFRawStream) => {
      const own = listsOn(drawing.dict);
      this.draw(drawing, own.length > 0 ? own : lists, [...lists, ...around], now);
    };
    const content = joined(contents);
    const commands = new Commands(content);
    for (let command = commands.next(); command; command = commands.next()) {
      if (commands.lacks) continue;
      if (command === 'q') saved.push({ ...now });
      else if (command === 'Q') now = saved.pop() ?? now;
      else if (command === 'Tf') now.font = this.font(find('Font', commands.name));
      else if (command === 'Tw') now.isSpaced = commands.numbers[0] !== 0;
      else if (command === 'Do') {
        const drawing = find('XObject', commands.name);
        if (drawing instanceof PDFRawStream && !isPicture(drawing)) inside(drawing);
      } else if (command === 'scn' || command === 'SCN') {
        const pattern = commands.name ? find('Pattern', commands.name) : undefined;
        // What the list of a pattern lacks, pdf.js takes from the one around it.
        if (pattern instanceof PDFRawStream) this.draw(pattern, [...listsOn(pattern.dict), ...lists], around, { isSpaced: false });
      } else if (command === 'gs') {
        const entry = find('ExtGState', commands.name);
        if (!(entry instanceof PDFDict)) continue;
        const [font, mask] = [entry.lookup(FONT), entry.lookup(name('SMask'))];
        if (font instanceof PDFArray && font.size() > 0) now.font = this.font(font.lookup(0));
        const group = mask instanceof PDFDict ? mask.lookup(name('G')) : undefined;
        if (group instanceof PDFRawStream) inside(group);
      } else if (command === 'Tj' || command === 'TJ' || command === '\'' || command === '"') {
        if (command === '"') now.isSpaced = commands.numbers[0] !== 0;
        for (const [from, to] of commands.texts) {
          const index = starts.findLastIndex((start) => start <= from);
          this.write(parts[index] as PDFRawStream, { from: from - starts[index]!, to: to - starts[index]!, font: now.font }, codesIn(content, from, to, now.font?.size ?? 1), now.isSpaced);
        }
      }
    }
  }

  private write(part: PDFRawStream, { from, to, font }: Omit<Place, 'font'> & { font?: Shown }, codes: number[], isSpaced: boolean): void {
    const places = this.places.get(part) ?? new Map<number, Place>();
    this.places.set(part, places);
    const known = places.get(from);
    // In one place it is written in this font, and in another one in that.
    if (known && known.font !== font) for (const one of [known.font, font]) if (one) one.isUnsure = true;
    if (!font) return;
    if (!known) places.set(from, { from, to, font });
    for (const code of codes) font.codes.add(code);
    font.isSpaced ||= isSpaced && font.size === 1 && codes.includes(32);
  }

  /** Nobody knows what is written in the fonts of this list, or of anything that can be drawn with it. */
  private giveUp(list: PDFDict): void {
    if (this.met.has(list)) return;
    this.met.set(list, new Set());
    const fonts = valuesOf(list.lookup(FONT));
    for (const state of valuesOf(list.lookup(name('ExtGState')))) {
      const [font, mask] = state instanceof PDFDict ? [state.lookup(FONT), state.lookup(name('SMask'))] : [];
      if (font instanceof PDFArray && font.size() > 0) fonts.push(font.lookup(0));
      if (mask instanceof PDFDict) this.giveUpBelow(mask.lookup(name('G')));
    }
    for (const font of fonts) {
      const shown = this.font(font);
      if (shown) shown.isUnsure = true;
      if (font instanceof PDFDict) for (const own of listsOn(font)) this.giveUp(own);
    }
    for (const drawing of ['XObject', 'Pattern'].flatMap((kind) => valuesOf(list.lookup(name(kind))))) this.giveUpBelow(drawing);
  }

  private giveUpBelow(drawing: PDFObject | undefined): void {
    if (drawing instanceof PDFRawStream) for (const own of listsOn(drawing.dict)) this.giveUp(own);
  }

  /** Writes the texts anew, with these codes in place of the old ones. */
  rewrite(codes: ReadonlyMap<Shown, ReadonlyMap<number, number>>): void {
    const others = new Set([...codes].filter(([, own]) => [...own].some(([code, next]) => code !== next)).map(([font]) => font));
    for (const [part, places] of this.places) {
      const own = [...places.values()].filter(({ font }) => others.has(font)).sort((one, other) => one.from - other.from);
      if (own.length === 0) continue;
      const content = unpacked(part);
      const texts = own.map(({ from, to, font }) => inHex(codesIn(content, from, to, font.size!).map((code) => codes.get(font)!.get(code)!), font.size!));
      const made = new Uint8Array(own.reduce((sum, { from, to }, index) => sum - (to - from) + texts[index]!.length, content.length));
      let [read, written] = [0, 0];
      const copy = (bytes: Uint8Array) => {
        made.set(bytes, written);
        written += bytes.length;
      };
      for (const [index, { from, to }] of own.entries()) {
        copy(content.subarray(read, from));
        copy(texts[index]!);
        read = to;
      }
      copy(content.subarray(read));
      replace(part, made);
    }
  }
}

/** Puts something else into a stream, whoever it is that leads to it. */
function replace(stream: PDFRawStream, bytes: Uint8Array): void {
  const { dict } = stream;
  for (const key of ['F', 'DecodeParms', 'DP']) dict.delete(name(key));
  dict.set(name('Filter'), name('FlateDecode'));
  stream.updateContents(dict.context.flateStream(bytes).getContents());
}

const listsOn = (dict: PDFDict, key = RESOURCES): PDFDict[] => {
  const list = dict.lookup(key);
  return list instanceof PDFDict ? [list] : [];
};

/** How many bytes a font has for each letter. */
function sizeOf(font: PDFDict): 1 | 2 | undefined {
  if (font.lookup(name('Subtype')) !== name('Type0')) return 1;
  const encoding = font.lookup(name('Encoding'));
  return encoding === name('Identity-H') || encoding === name('Identity-V') ? 2 : undefined;
}

const digitOf = (byte: number) => (byte >= 0x30 && byte <= 0x39 ? byte - 0x30 : (byte | 0x20) >= 0x61 && (byte | 0x20) <= 0x66 ? (byte | 0x20) - 0x57 : -1);
/** What stands for these after a backslash. */
const ESCAPED = new Map([[0x6e, 10], [0x72, 13], [0x74, 9], [0x62, 8], [0x66, 12]]);

/** The bytes of a text that is written from here to there, as pdf.js reads them. */
function bytesIn(content: Uint8Array, from: number, to: number): number[] {
  const bytes: number[] = [];
  if (content[from] === 0x3c) {
    let half = -1;
    for (let at = from + 1; at < to; at++) {
      const digit = isSpace(content[at]!) ? -1 : digitOf(content[at]!);
      if (digit < 0) continue;
      if (half >= 0) bytes.push(half * 16 + digit);
      half = half >= 0 ? -1 : digit;
    }
    return half >= 0 ? [...bytes, half * 16] : bytes;
  }
  const end = content[to - 1] === 0x29 ? to - 1 : to;
  for (let at = from + 1; at < end; at++) {
    const byte = content[at]!;
    if (byte !== 0x5c) {
      bytes.push(byte);
      continue;
    }
    const next = content[++at]!;
    if (next >= 0x30 && next <= 0x37) {
      // Up to three digits are the number of a byte.
      let value = next - 0x30;
      for (let more = 0; more < 2 && content[at + 1]! >= 0x30 && content[at + 1]! <= 0x37; more++) value = value * 8 + content[++at]! - 0x30;
      bytes.push(value & 0xff);
    } else if (next === 13) {
      // A text that goes on in the next line.
      if (content[at + 1] === 10) at++;
    } else if (next !== 10) {
      bytes.push(ESCAPED.get(next) ?? next);
    }
  }
  return bytes;
}

function codesIn(content: Uint8Array, from: number, to: number, size: 1 | 2): number[] {
  const bytes = bytesIn(content, from, to);
  return size === 1 ? bytes : Array.from({ length: Math.ceil(bytes.length / 2) }, (_, index) => bytes[index * 2]! * 256 + (bytes[index * 2 + 1] ?? 0));
}

const DIGITS = new TextEncoder().encode('0123456789ABCDEF');

function inHex(codes: number[], size: 1 | 2): Uint8Array {
  const text = new Uint8Array(codes.length * size * 2 + 2);
  text[0] = 0x3c;
  let at = 1;
  for (const code of codes) for (let shift = size * 8 - 4; shift >= 0; shift -= 4) text[at++] = DIGITS[(code >> shift) & 15]!;
  text[at] = 0x3e;
  return text;
}
