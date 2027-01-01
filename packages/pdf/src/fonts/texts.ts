import { PDFArray, PDFDict, PDFName, PDFRawStream, type PDFObject, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { Commands, isSpace, joined, nameOf, replaceIn, unpacked } from '../content.ts';
import { contentsOf, isPicture, notesOf, resourcesOf } from '../copy/drawn.ts';
import { allLooksOf, fontsFor, fontsForAnyField, valuesOf, withParents } from '../copy/resources.ts';
import { LISTS, type Names } from './names.ts';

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
  /** What was read already, with which lists and, if it asks for something that they do not have, with which ones around them. */
  private readonly met = new Map<PDFObject, Set<string>>();
  /** What is being read: a drawing, the one in it, and so on. */
  private readonly open = new Set<PDFObject>();
  /** The lists of which nobody knows what is written with them. */
  private readonly givenUp = new Set<PDFDict>();
  private readonly numbers = new Map<unknown, number>();
  private readonly form?: PDFDict;
  /** The list of the form, with only those of its fonts that may be needed for any field. */
  private forAnyField?: PDFDict;

  /** `form` is the one that the fields on the pages belong to, if there are any. `names` gets what all the contents ask for by name. */
  constructor(form: PDFObject | undefined, private readonly names?: Names) {
    if (form instanceof PDFDict) this.form = form;
  }

  get fonts(): Shown[] {
    return [...new Set(this.byFont.values())];
  }

  /** Takes in all that a page writes. */
  on(page: PDFPageLeaf): void {
    const own = resourcesOf(page);
    const lists = own ? [own] : [];
    const notes = notesOf(page);
    this.read(contentsOf(page), lists, [], { isSpaced: false });
    const fields = notes.filter((note) => note.lookup(name('Subtype')) === name('Widget'));
    const ofForm = this.form ? listsOn(this.form, name('DR')) : [];
    for (const note of notes) for (const look of allLooksOf(note)) {
      if (!(look instanceof PDFRawStream) || isPicture(look)) continue;
      const own = listsOn(look.dict);
      // Fields, and notes that are a text, also say what the font for it is called in there.
      if (note.has(name('DA')) || fields.includes(note)) for (const list of own) this.names?.keep(list);
      this.draw(look, own, [...lists, ...ofForm], { isSpaced: false });
    }
    if (fields.length === 0) return;
    // Whoever fills in a field may need any letter of the fonts that it has a list of itself, and of some that the form has.
    for (const field of fields.flatMap(withParents)) for (const list of listsOn(field, name('DR'))) this.giveUp(list);
    for (const list of ofForm) {
      this.names?.keep(list);
      this.forAnyField ??= onlyWith(list, fontsForAnyField(list));
      this.giveUp(this.forAnyField);
    }
    // pdf.js first looks for the one that the field names in what it looks like now.
    for (const field of fields) {
      const called = fontsFor(field, this.form);
      for (const list of [...allLooksOf(field).flatMap((look) => (look instanceof PDFRawStream ? listsOn(look.dict) : [])), ...ofForm]) {
        const fonts = list.lookup(FONT);
        for (const one of fonts instanceof PDFDict ? called : []) {
          const font = (fonts as PDFDict).lookup(one);
          if (!(font instanceof PDFDict)) continue;
          this.drawLetters(font, [list, ...lists, ...ofForm]);
          this.font(font)!.isUnsure = true;
        }
      }
    }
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
    }
    return shown;
  }

  /** A number of its own for anything, to know it again by. */
  private numberOf(thing: unknown): number {
    if (!this.numbers.has(thing)) this.numbers.set(thing, this.numbers.size);
    return this.numbers.get(thing)!;
  }

  /**
   * Something that is drawn with these lists. `around` is where some readers look for what the lists do not have. Gives back whether
   * anything in it asks for that. If not, it is read only once, and all the pages may draw it.
   */
  private draw(drawing: PDFRawStream, lists: PDFDict[], around: PDFDict[], state: State): boolean {
    return this.once(drawing, lists, around, state, () => this.read([drawing], lists, around, state));
  }

  /** The letters of some fonts are small drawings, and may have a text in them. Without a list of its own pdf.js takes the one of the page. */
  private drawLetters(font: PDFDict, around: PDFDict[]): boolean {
    const [lists, letters] = [listsOn(font), font.lookup(name('CharProcs'))];
    // They begin with what is set for the text that they are in, and nobody asks here what that is.
    const state = { isSpaced: true };
    return letters instanceof PDFDict && this.once(font, lists, around, state, () =>
      // All of them are read, also after the first one that looks around.
      valuesOf(letters).map((letter) => letter instanceof PDFRawStream && this.draw(letter, lists, around, state)).some(Boolean));
  }

  private once(thing: PDFObject, lists: PDFDict[], around: PDFDict[], state: State, read: () => boolean): boolean {
    const keyOf = (...more: unknown[]) => [...lists, state.font, state.isSpaced, ...more].map((one) => this.numberOf(one)).join();
    const [own, whole] = [keyOf(), keyOf('around', ...around)];
    const known = this.met.get(thing) ?? new Set();
    this.met.set(thing, known);
    // In a damaged file a drawing may lead to itself.
    if (known.has(own) || this.open.has(thing)) return false;
    if (known.has(whole)) return true;
    this.open.add(thing);
    const looksAround = read();
    this.open.delete(thing);
    known.add(looksAround ? whole : own);
    return looksAround;
  }

  private read(parts: PDFObject[], lists: PDFDict[], around: PDFDict[], start: State): boolean {
    let contents: Uint8Array[];
    try {
      contents = parts.map((part) => unpacked(part));
    } catch {
      for (const list of [...lists, ...around]) this.giveUp(list);
      return true;
    }
    let looksAround = false;
    this.names?.see([...lists, ...around]);
    /** Where each part begins in all of it. */
    const starts = contents.map((_, index) => contents.slice(0, index).reduce((sum, { length }) => sum + length + 1, 0));
    /** In which part something stands, and where there. */
    const placeOf = ([from, to]: [number, number]) => {
      const index = starts.findLastIndex((start) => start <= from);
      return { part: parts[index] as PDFRawStream, from: from - starts[index]!, to: to - starts[index]! };
    };
    /** What a command asks for by its name, and whether only some readers find it, because the lists do not have it, but one around them. */
    const find = (kind: PDFName, at: [number, number]): [found?: PDFObject, isAround?: boolean] => {
      const key = nameOf(commands.name);
      const among = (resources: PDFDict[]) => resources.map((one) => one.lookup(kind)).filter((list) => list instanceof PDFDict);
      const own = among(lists);
      const all = [...own, ...among(around)];
      const index = all.findIndex((list) => list.lookup(key));
      const { part, ...place } = placeOf(at);
      this.names?.ask(part, { ...place, key }, index < 0 ? all : all.slice(0, index + 1));
      looksAround ||= index < 0 || index >= own.length;
      return [all[index]?.lookup(key), index >= own.length];
    };
    /** The font that comes next. pdf.js does not look around for it, and others do. So nobody can say which letters it is that they show. */
    const take = (font: PDFObject | undefined, isAround = false, before?: Shown): Shown | undefined => {
      if (font instanceof PDFDict && this.drawLetters(font, [...lists, ...around])) looksAround = true;
      if (!isAround || !font) return this.font(font);
      this.giveUp(lists.concat(around)[0]!.context.obj({ Font: { Font: font } }));
      return before;
    };

    let now: State = { ...start };
    const saved: State[] = [];
    /** A drawing with no list of its own has the one of what it is drawn in. */
    const inside = (drawing: PDFRawStream) => {
      const own = listsOn(drawing.dict);
      if (this.draw(drawing, own.length > 0 ? own : lists, [...lists, ...around], now)) looksAround = true;
    };
    const content = joined(contents);
    const commands = new Commands(content);
    for (let command = commands.next(); command; command = commands.next()) {
      const kind = LISTS.get(command);
      const [found, isAround] = kind && commands.nameAt ? find(kind, commands.nameAt) : [];
      if (commands.lacks) continue;
      if (command === 'q') saved.push({ ...now });
      else if (command === 'Q') now = saved.pop() ?? now;
      else if (command === 'Tf') now.font = take(found, isAround);
      else if (command === 'Tw') now.isSpaced = commands.numbers[0] !== 0;
      else if (command === 'Do') {
        if (found instanceof PDFRawStream && !isPicture(found)) inside(found);
      } else if (command === 'scn' || command === 'SCN') {
        // What the list of a pattern lacks, pdf.js takes from the one around it.
        if (found instanceof PDFRawStream && this.draw(found, [...listsOn(found.dict), ...lists], around, { isSpaced: false })) looksAround = true;
      } else if (command === 'gs') {
        if (!(found instanceof PDFDict)) continue;
        const [font, mask] = [found.lookup(FONT), found.lookup(name('SMask'))];
        if (font instanceof PDFArray && font.size() > 0) now.font = take(font.lookup(0), isAround, now.font);
        const group = mask instanceof PDFDict ? mask.lookup(name('G')) : undefined;
        if (group instanceof PDFRawStream) inside(group);
      } else if (command === 'Tj' || command === 'TJ' || command === '\'' || command === '"') {
        if (command === '"') now.isSpaced = commands.numbers[0] !== 0;
        for (const at of commands.texts) this.write({ ...placeOf(at), font: now.font }, codesIn(content, ...at, now.font?.size ?? 1), now.isSpaced);
      }
    }
    return looksAround;
  }

  private write({ part, from, to, font }: Omit<Place, 'font'> & { part: PDFRawStream; font?: Shown }, codes: number[], isSpaced: boolean): void {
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
    if (this.givenUp.has(list)) return;
    this.givenUp.add(list);
    this.names?.keep(list);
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
    for (const [part, places] of this.places) {
      const own = [...places.values()].filter(({ font }) => codes.has(font));
      if (own.length === 0) continue;
      const content = unpacked(part);
      replaceIn(part, own.map(({ from, to, font }) => ({ from, to, bytes: inHex(codesIn(content, from, to, font.size!).map((code) => codes.get(font)!.get(code)!), font.size!) })));
    }
  }
}

const listsOn = (dict: PDFDict, key = RESOURCES): PDFDict[] => {
  const list = dict.lookup(key);
  return list instanceof PDFDict ? [list] : [];
};

/** These resources, with no other fonts than those. */
function onlyWith(resources: PDFDict, fonts: PDFName[]): PDFDict {
  const all = resources.lookup(FONT);
  const made = resources.clone();
  if (all instanceof PDFDict) made.set(FONT, resources.context.obj(Object.fromEntries(fonts.map((one) => [one.decodeText(), all.get(one)!]))));
  return made;
}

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
