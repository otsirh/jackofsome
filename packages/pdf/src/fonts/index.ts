import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFString, type PDFContext, type PDFDocument, type PDFObject, type PDFRef } from '@cantoo/pdf-lib';
import { breathe } from '@jackofsome/kit';
import { lacksRoom } from '../blame.ts';
import { unpacked } from '../content.ts';
import type { Box } from '../copy/geometry.ts';
import { FONT_FILES, isInside } from '../copy/resources.ts';
import { Digest } from '../digest.ts';
import { NAMED } from '../named.ts';
import { areCounted } from '../unnamed.ts';
import { Cff } from './cff.ts';
import { encodingOf, isNumber, isTelling, letterNamed, listed, nameIn, nameOfLetter, standardName, type Encoding } from './encodings.ts';
import { meaningsIn, tableOf, UNKNOWN } from './meanings.ts';
import { Names } from './names.ts';
import { Texts, type Shown } from './texts.ts';
import { TrueType } from './truetype.ts';
import { Type1 } from './type1.ts';
import { Type3 } from './type3.ts';

const name = PDFName.of;
const [BASE_FONT, DESCRIPTOR, ENCODING, SUBTYPE, WIDTHS] = [name('BaseFont'), name('FontDescriptor'), name('Encoding'), name('Subtype'), name('Widths')];

/**
 * Takes out of the fonts of these pages (zero-based) every letter that the pages do not show, and numbers the others anew.
 *
 * Most programs put only the letters that a document uses into its fonts, and many number them in the order in which they come
 * up. So the font of a page that stays would tell which letters, and nearly which words, were on the ones that do not. The new
 * numbers go by what these pages show, so that they are the same whatever was on the others, and so is everything else that the
 * font says of its letters.
 *
 * What a page looks like does not change, nor what there is to read or to copy. Where that is not sure, a font stays as it is.
 * Gives back which of the pages have such a font, if one of the pages that nobody is to know of is written in it as well. Those are
 * `others`, or all that are not among these.
 */
export async function cutFonts(doc: PDFDocument, kept: number[], others = doc.getPageIndices().filter((index) => !kept.includes(index))): Promise<number[]> {
  const pages = doc.getPages().map(({ node }) => node);
  const form = doc.catalog.lookup(name('AcroForm'));
  const texts = new Texts(form);
  for (const index of kept) {
    texts.on(pages[index]!);
    await breathe();
  }
  const codes = new Map<Shown, ReadonlyMap<number, number>>();
  for (const shown of texts.fonts) {
    try {
      codes.set(shown, cut(doc.context, shown));
    } catch (error) {
      if (lacksRoom(error)) throw error;
    }
    await breathe();
  }
  texts.rewrite(codes);

  const left = new Set(texts.fonts.flatMap((shown) => (codes.has(shown) ? [] : [...shown.fonts].flatMap(marksOf))));
  const telling = new Set<string>();
  const elsewhere = new Texts(form);
  const met = new Set<PDFDict>();
  for (const index of others) {
    // There may be thousands of these pages, and mostly the first ones say it already.
    if (telling.size === left.size) break;
    elsewhere.on(pages[index]!);
    for (const font of elsewhere.fonts.flatMap(({ fonts }) => [...fonts])) {
      if (met.has(font)) continue;
      met.add(font);
      for (const mark of marksOf(font)) if (left.has(mark)) telling.add(mark);
    }
    await breathe();
  }
  const named: number[] = [];
  for (const index of telling.size > 0 ? kept : []) {
    const own = new Texts(form);
    own.on(pages[index]!);
    if (own.fonts.some(({ fonts }) => [...fonts].flatMap(marksOf).some((mark) => telling.has(mark)))) named.push(index);
    await breathe();
  }
  return named;
}

/**
 * Gives new names to all that these pages (zero-based) ask for in their lists of resources, by what they show and nothing else.
 * It comes after `cutFonts`: some letters are drawings, and those that are only on other pages ask for something as well.
 */
export async function renameAll(doc: PDFDocument, kept: number[]): Promise<void> {
  const names = new Names();
  const texts = new Texts(doc.catalog.lookup(name('AcroForm')), names);
  for (const index of kept) {
    texts.on(doc.getPage(index).node);
    await breathe();
  }
  names.renew();
}

/**
 * What in a font may say which letters a document uses: its file, its table of letters, its list of widths. Two fonts that
 * share one of them tell the same. A font that has none of it, as those that every reader has itself, tells nothing, and neither
 * does a list of all the widths, or a file with more letters than can be written with it.
 */
function marksOf(font: PDFDict): string[] {
  const below = font.lookup(name('DescendantFonts'));
  const own = below instanceof PDFArray ? below.lookup(0) : undefined;
  return [font, own, own instanceof PDFDict ? own.lookup(DESCRIPTOR) : font.lookup(DESCRIPTOR)].flatMap((dict) => (dict instanceof PDFDict ? dict.entries() : []))
    .filter(([key]) => TELLING.includes(key) && !(key === WIDTHS && hasAllWidths(font)) && !(FONT_FILES.includes(key) && hasMoreThanCodes(font))).map(([key, value]) => `${key} ${value}`);
}
const TELLING = [...FONT_FILES, WIDTHS, ...['ToUnicode', 'W', 'CharProcs'].map(name)];

/** Nobody writes with so many letters. */
function hasAllWidths(font: PDFDict): boolean {
  const widths = listed(font.lookup(WIDTHS));
  return widths.length >= 200 && widths.every((width) => Number(numberIn(width)) > 0);
}

/** Whether the file of a font with one byte for each letter has more of them than there are bytes. Then nobody has cut it down to those of a document. */
function hasMoreThanCodes(font: PDFDict): boolean {
  if (font.lookup(SUBTYPE) === name('Type0')) return false;
  const descriptor = font.lookup(DESCRIPTOR);
  const file = descriptor instanceof PDFDict ? FONT_FILES.map((key) => descriptor.lookup(key)).find(Boolean) : undefined;
  if (!file) return false;
  let hasMore = whole.get(file);
  if (hasMore === undefined) {
    try {
      const program = programOf(unpacked(file));
      hasMore = Array.from({ length: program.count }, (_, id) => id).filter((id) => !program.isEmpty(id)).length > 256;
    } catch {
      hasMore = false;
    }
    whole.set(file, hasMore);
  }
  return hasMore;
}
/** What was found out of these files: every page may have its own list with the same font. */
const whole = new WeakMap<PDFObject, boolean>();

/** Makes a font anew with only the letters that are shown, and gives back which code each of them has now. */
function cut(context: PDFContext, shown: Shown): ReadonlyMap<number, number> {
  const [font] = shown.fonts as Iterable<PDFDict> as [PDFDict];
  if (shown.isUnsure || !shown.size) throw new Error('Nobody knows here what is written in this font');
  const made = (font.lookup(SUBTYPE) === name('Type0') ? composite : isInside(font) ? simple : outside)(context, font, shown);
  for (const dict of shown.fonts) {
    for (const key of dict.keys()) dict.delete(key);
    for (const [key, value] of made.font.entries()) dict.set(key, value);
  }
  return made.codes;
}

interface Made {
  font: PDFDict;
  /** The new code of each old one. */
  codes: ReadonlyMap<number, number>;
}

// ------------------------------------------------------- fonts with one byte for each letter

const SPACE = 32;
const bytes = (...runs: [from: number, to: number][]) => runs.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, index) => from + index));
/** The new codes, in the order in which they are given out: first those that are signs in every encoding, and the space never. */
const BYTES = bytes([33, 126], [161, 255], [1, 31], [127, 160], [0, 0]);
/** And those that are no letter for anybody who takes them for one. */
const NO_LETTERS = bytes([1, 8], [14, 31], [128, 159]);

/**
 * New codes for the letters that are shown, in the order in which they come up, but for those that stay. A reader may have
 * nothing but the code to go by. Where that `isGuessed`, it is one that can be taken for no letter.
 */
function renumbered(shown: Shown, stays: (code: number) => boolean, isGuessed: (code: number) => boolean = () => false): Map<number, number> {
  // Readers set words further apart wherever there is the code 32, and nowhere else.
  const staying = new Set([...shown.codes].filter((code) => stays(code) || (shown.isSpaced && code === SPACE)));
  const taken = new Set(staying);
  const next = (code: number) => {
    const free = [...(isGuessed(code) ? NO_LETTERS : []), ...BYTES].find((one) => !taken.has(one));
    if (free === undefined) throw new Error('There are more letters than codes for them');
    taken.add(free);
    return free;
  };
  return new Map([...shown.codes].map((code) => [code, staying.has(code) ? code : next(code)] as const));
}

/** How wide the letters with these codes are, as a font lists it. What is between them has no width. */
function widthsOf(widths: [number, number][]): { FirstChar: number; LastChar: number; Widths: number[] } {
  const own = new Map(widths);
  const [first, last] = own.size === 0 ? [SPACE, SPACE] : [Math.min(...own.keys()), Math.max(...own.keys())];
  return { FirstChar: first, LastChar: last, Widths: Array.from({ length: last - first + 1 }, (_, index) => own.get(first + index) ?? 0) };
}

const differencesOf = (names: Iterable<[number, string]>): PDFObject[] => Array.from(names, ([code, own]) => [PDFNumber.of(code), name(own)]).flat();

/**
 * A font that is not in the file, because every computer has it or one like it. Word leaves out Arial and Times New Roman. It tells
 * which letters a document uses all the same: the others have the width 0 in its list. Readers take another font for it, and look
 * up each letter by its name.
 */
function outside(context: PDFContext, font: PDFDict, shown: Shown): Made {
  const said = font.lookup(DESCRIPTOR);
  const descriptor = said instanceof PDFDict ? said : context.obj({});
  if (PART.test(nameOfFont(font, descriptor))) throw new Error('This is a part of a font, and the file does not have it');
  const encoding = encodingOf(font);
  const meanings = meaningsIn(font);
  if (hasAllWidths(font) && !meanings) throw new Error('This font tells nothing of the letters');
  // A code that goes by an encoding is the same in every document. The names that a font gives to others may come as it needs them.
  const codes = renumbered(shown, (code) => !encoding.own.has(code) || encoding.own.get(code) === nameIn(encoding.base ?? 'StandardEncoding', code));
  const sorted = Array.from(codes).sort(([, one], [, other]) => one - other);
  const letterOf = (code: number) => {
    const letter = letterNamed(encoding.nameOf(code) ?? '');
    if (letter === undefined) throw new Error('Nobody knows here what a letter of this font stands for');
    return letter;
  };

  const made = context.obj({ Type: 'Font', Subtype: font.lookup(SUBTYPE)!, BaseFont: font.lookup(BASE_FONT)! });
  const named = font.lookup(ENCODING);
  if (named instanceof PDFDict) {
    const names = sorted.filter(([code]) => encoding.own.has(code) && letterOf(code)).map(([code, next]): [number, string] => [next, encoding.own.get(code)!]);
    const base = named.lookup(name('BaseEncoding'));
    made.set(ENCODING, context.obj({ Type: 'Encoding', ...(base && { BaseEncoding: base }), ...(names.length > 0 && { Differences: differencesOf(names) }) }));
  } else if (named) {
    made.set(ENCODING, named);
  }
  if (meanings) made.set(name('ToUnicode'), tableOf(context, sorted.map(([code, next]) => [next, meanings(code) || letterOf(code)] as const), 1));
  if (font.has(WIDTHS)) {
    const widthOf = widthsIn(font, descriptor);
    const widths = sorted.map(([code, next]): [number, number] => [next, widthOf(code)]);
    // If all of them are as wide as one another, pdf.js takes a typewriter. So one more, that nobody writes, keeps it from that.
    const areAlike = (all: (number | undefined)[]) => new Set([numberIn(descriptor.lookup(name('MissingWidth'))), ...all].filter(Boolean)).size < 2;
    const other = BYTES.find((code) => !widths.some(([own]) => own === code));
    if (other !== undefined && areAlike(widths.map(([, width]) => width)) && !areAlike(listed(font.lookup(WIDTHS)).map(numberIn))) widths.push([other, 1]);
    for (const [key, value] of Object.entries(widthsOf(widths))) made.set(name(key), context.obj(value as number));
  }
  if (descriptor === said) {
    const kept = [...OF_FONT, ...MEASURES, ...['FontName', 'Flags', 'FontBBox', 'MissingWidth'].map(name)];
    made.set(DESCRIPTOR, context.register(saying(kept, descriptor, context.obj({ Type: 'FontDescriptor' }))));
  }
  return { font: made, codes };
}

function simple(context: PDFContext, font: PDFDict, shown: Shown): Made {
  const isDrawn = font.lookup(SUBTYPE) === name('Type3');
  // A font of drawings may do without.
  const descriptor = isDrawn && !font.has(DESCRIPTOR) ? context.obj({}) : dictIn(font, 'FontDescriptor');
  const encoding = encodingOf(font);
  const meanings = meaningsIn(font);
  const widthOf = widthsIn(font, descriptor);

  const program = isDrawn ? new Type3(font) : programOf(fileIn(descriptor));
  const flags = numberIn(descriptor.lookup(name('Flags'))) ?? 0;
  const isSymbolic = (flags & 4) !== 0 && !(program instanceof TrueType && (flags & 32) !== 0 && encoding.base === undefined && encoding.own.size > 0);
  const find = program instanceof TrueType ? findIn(program, encoding, isSymbolic) : findByName(program, encoding, isSymbolic);
  const isBlank = (id: number | undefined) => id === undefined || (program instanceof TrueType && program.isEmpty(id));
  const isHere = (code: number) => {
    try {
      // The space says nothing of the others where it has the code that it has everywhere.
      return code !== SPACE && !isBlank(find(code).id) && widthOf(code) > 0;
    } catch {
      return false;
    }
  };
  const isCounted = areCounted(isHere, widthOf, PART.test(nameOfFont(font, descriptor)));

  // In the usual encodings a letter has the same code in every document. So that tells nothing, and these codes can stay, as long
  // as all of them go by it: some programs name an encoding and number their letters all the same.
  const usual = encoding.base ?? ((flags & 36) === 32 ? 'StandardEncoding' : undefined);
  const inUsual = [...shown.codes].filter((code) => !encoding.own.has(code));
  /** Whether the table says something else of a letter than the encoding. Then the encoding is not true, and the codes are only numbers. */
  const isOther = (code: number) => usual !== undefined && Boolean(meanings?.(code)) && meanings!(code) !== letterNamed(nameIn(usual, code) ?? '');
  const isTrue = !isCounted && !inUsual.some(isOther);
  const isUsual = usual !== undefined && inUsual.every((code) => nameIn(usual, code) !== undefined && !isOther(code) && (meanings?.(code) || (isTrue && (flags & 4) === 0)));

  /**
   * With a table, readers ask for the name of a letter only where the font has an encoding, and only for those that stand in it. In
   * a font of drawings they do not ask at all then.
   */
  const outerName = (code: number) => (isDrawn && meanings ? undefined : encoding.nameOf(code));
  /**
   * Which text a code stands for, by the table of the font or else by the name of the letter. Nothing if neither says it and
   * nobody has read anything there either. It goes by what `markUnnamed` has pdf.js read, for the new font to read the same.
   */
  const textOf = (code: number, { id, name: inside }: ReturnType<Find>): string | undefined => {
    const said = meanings?.(code);
    if (said) return said;
    const own = outerName(code);
    const called = own ?? (meanings || program instanceof TrueType ? undefined : inside);
    // What pdf.js does not know of itself goes by the name in the font file also where the table has nothing.
    if (called === undefined && inside && isTelling(inside) && /[._]/.test(inside)) throw new Error(`${inside} is read by the parts of this name`);
    const letter = called === undefined ? NAMED.get(inside ?? '') : letterNamed(called);
    if (letter && !isTrue && code !== SPACE && called === nameIn(encoding.base ?? 'StandardEncoding', code)) throw new Error('It may be that the codes of this font only count its letters');
    if (letter) return letter;
    const isNamed = called !== undefined && called !== '.notdef' && !isNumber(called);
    // Readers may know a name that nobody knows here. So it stays, but a font with TrueType outlines has no place for it.
    if (isNamed && program instanceof TrueType) throw new Error(`Nobody knows here which letter ${called} is`);
    if (code < SPACE || (isCounted && !isNamed && code !== SPACE) || (own !== undefined && isTelling(own) && !/[._]/.test(own) && own.charCodeAt(0) !== code)) return undefined;
    if (code === SPACE && !meanings && isBlank(id)) return ' ';
    // Readers take the code itself for the letter then. That may be right, or only a number of this document.
    throw new Error('Nobody knows here what a letter of this font stands for');
  };
  /** Whether the names of a font of drawings are asked for. Readers do not do so once it has a table. */
  const isByName = isDrawn && !meanings;
  const all = new Map(Array.from(shown.codes, (code) => {
    const found = find(code);
    return [code, { ...found, text: textOf(code, found) }] as const;
  }));
  // If nobody knows the name of such a letter, its code is all that there is.
  const isGuessed = (code: number) => {
    const { name, text } = all.get(code)!;
    return text === undefined && (isByName || (name !== undefined && isTelling(name)));
  };
  const codes = renumbered(shown, (code) => isUsual && inUsual.includes(code), isGuessed);
  const letters = Array.from(codes, ([code, next]) => {
    const letter = all.get(code)!;
    return { ...letter, code: next, width: widthOf(code), isAsked: letter.name !== undefined && (!meanings || outerName(code) !== undefined) };
  }).sort((one, other) => one.code - other.code);
  const drawn = letters.filter((letter): letter is typeof letter & { id: number } => letter.id !== undefined);

  /** The names that the new font has for its letters. */
  const names = new Map<number, string>();
  // A name that says what the letter is stays. Any other may say how many there were before it in the document.
  const taken = new Set<string>();
  for (const { code, id, name, text } of program instanceof TrueType ? [] : letters) {
    // For a name without a shape readers draw the sign for a missing letter, and for a code without a name nothing at all.
    if (id === undefined && name === undefined) continue;
    const stays = name !== undefined && (isByName ? Boolean(text) || isTelling(name) : !taken.has(name) && isTelling(name) && (!text || letterNamed(name) === text));
    const own = stays ? name : `g${code}`;
    names.set(code, own);
    taken.add(own);
  }
  const named = drawn.map(({ id, code }) => ({ id, name: names.get(code)!, cid: 0 }));

  const result = context.obj({
    Type: 'Font', ...widthsOf(Array.from(codes, ([code, next]) => [next, widthOf(code)])),
    ...(names.size > 0 && { Encoding: { Type: 'Encoding', Differences: differencesOf(names) } }),
  });
  const title = nameOfFont(font, descriptor).replace(PART, '');
  const own = { codes: drawn.map(({ code }) => code), hasMissing: drawn.length < letters.length };
  if (program instanceof Type3) {
    for (const [key, value] of program.with(named, context).entries()) result.set(key, value);
    if (title) result.set(DESCRIPTOR, context.register(saying(OF_FONT, descriptor, context.obj({ Type: 'FontDescriptor', FontName: title, Flags: flags }))));
  } else {
    const made = program instanceof TrueType ? program.with(drawn.map(({ id }) => id), { ...own, names: drawn.map(({ text }) => nameOfLetter(text)) }) : program.with(named, { ...own, title });
    const tagged = withTag(title, made.bytes);
    result.set(SUBTYPE, name(program instanceof TrueType ? 'TrueType' : 'Type1'));
    result.set(BASE_FONT, name(tagged));
    result.set(DESCRIPTOR, descriptorOf(context, descriptor, { title: tagged, flags: (flags & ~32) | 4, ...made, program, isComposite: false }));
  }
  const table = letters.map(({ code, id, name, text, width, isAsked }) => [code, text || (isAsked && names.get(code) === name ? '' : unsaid(program, id, width))] as const)
    .filter(([, text]) => text);
  // Chrome never asks for the names of drawings, and takes the codes for the letters. These are new ones, so there is a table also
  // where there was none. Others do not ask for them either then, and may know a name that nobody knows here.
  if (table.length > 0 && (!isByName || letters.every(({ text }) => text))) result.set(name('ToUnicode'), tableOf(context, table, 1));
  return { font: result, codes };
}

/** What to say of a letter of which the file says nothing. If there is nothing to see where it is, that is a space: see `markUnnamed`. */
const unsaid = (program: TrueType | Cff | Type1 | Type3, id: number | undefined, width: number) => (id !== undefined && width > 0 && program.isEmpty(id) ? ' ' : UNKNOWN);

/** What is known of the letter of a code: its number in the font file, if it has one there, and what it is called. */
type Find = (code: number) => { id?: number; name?: string };

function findIn(program: TrueType, encoding: Encoding, isSymbolic: boolean): Find {
  const hasEncoding = encoding.base !== undefined || encoding.own.size > 0;
  const nameOf = (code: number) => encoding.nameOf(code) ?? (isSymbolic ? undefined : standardName(code));
  const letterOf = (code: number) => {
    const called = nameOf(code);
    const letter = called === undefined ? undefined : letterNamed(called);
    if (called !== undefined && called !== '.notdef' && letter === undefined) throw new Error(`Nobody knows here which letter ${called} is`);
    return letter;
  };
  const find = program.lookUp({ isSymbolic, letterOf: hasEncoding ? letterOf : undefined });
  return (code) => ({ id: find(code), name: nameOf(code) });
}

function findByName(program: Cff | Type1 | Type3, encoding: Encoding, isSymbolic: boolean): Find {
  const builtIn = encoding.base === undefined ? program.encoding() : undefined;
  return (code) => {
    if (program instanceof Type3 && !encoding.own.has(code)) throw new Error('A letter of this font has no name');
    const own = builtIn?.get(code);
    const called = encoding.nameOf(code) ?? (own === undefined ? (isSymbolic ? undefined : standardName(code)) : program.names[own]);
    // Under such a code readers draw the sign for a missing letter, but nothing if the font goes only by its own encoding.
    if (called === undefined) return encoding.base === undefined && isSymbolic ? {} : { name: '.notdef' };
    if (!isSymbolic && own !== undefined && !encoding.own.has(code) && called !== standardName(code)) throw new Error('This font says two things of a code');
    if (own !== undefined && !encoding.own.has(code)) return { id: own, name: called };
    const id = program.names.indexOf(called);
    if (program instanceof Type3) return { id: id < 0 ? undefined : id, name: called };
    // Many programs leave out the space. For any other letter some readers go on looking, and find it by another name.
    if (id < 0 && !/^(?:space|nbspace|nonbreakingspace|\.notdef)$/.test(called)) throw new Error(`The font does not have the letter ${called}`);
    return { id: id < 0 ? undefined : id, name: called };
  };
}

/** How wide each letter is, in thousandths of its size. */
function widthsIn(font: PDFDict, descriptor: PDFDict): (code: number) => number {
  const widths = font.lookup(WIDTHS);
  if (!(widths instanceof PDFArray)) throw new Error('This font does not say how wide its letters are');
  const first = numberIn(font.lookup(name('FirstChar'))) ?? 0;
  const missing = numberIn(descriptor.lookup(name('MissingWidth'))) ?? 0;
  return (code) => (code >= first && code < first + widths.size() ? numberIn(widths.lookup(code - first)) : undefined) ?? missing;
}

// ------------------------------------------------------ fonts with two bytes for each letter

/** In these collections each letter has its number, in any document. So that tells nothing, and readers know by it which letter it is. */
const COLLECTIONS = ['GB1', 'CNS1', 'Japan1', 'Korea1'];

function composite(context: PDFContext, font: PDFDict, shown: Shown): Made {
  const below = font.lookup(name('DescendantFonts'));
  const own = below instanceof PDFArray ? below.lookup(0) : below;
  if (!(own instanceof PDFDict)) throw new Error('There is no font behind this one');
  const descriptor = dictIn(own, 'FontDescriptor');
  const isVertical = font.lookup(name('Encoding')) === name('Identity-V');
  const collection = dictIn(own, 'CIDSystemInfo');
  const ordering = collection.lookup(name('Ordering'));
  const hasNumbers = ordering instanceof PDFString && COLLECTIONS.includes(ordering.decodeText());
  const meanings = meaningsIn(font);
  const program = programOf(fileIn(descriptor));
  if (program instanceof Type1) throw new Error('This font has one byte for each letter, and not two');
  if (hasNumbers && program instanceof Cff && !program.hasNumbers) throw new Error('This font is of a collection, and its letters have no numbers in it');

  const find = program instanceof TrueType ? findByMap(own, program) : findByNumber(program);
  // If no shape is looked up under the first numbers, readers take the codes for the letters themselves. See `markUnnamed`.
  const isLookedUp = own.lookup(name('CIDToGIDMap')) instanceof PDFRawStream;
  if (!meanings && !hasNumbers && isLookedUp && !Array.from({ length: 31 }, (_, index) => index + 1).some((code) => ![9, 10, 13].includes(code) && find(code))) {
    throw new Error('It may be that the codes of this font are its letters');
  }
  const used = hasNumbers ? [...shown.codes].sort((one, other) => one - other) : [...shown.codes];
  const all = used.map((code) => ({ code, id: find(code) }));
  const drawn = all.filter((letter): letter is typeof letter & { id: number } => letter.id !== undefined);
  // First those that the font has, for its letters to be numbered one after the other, and then those that it lacks.
  const codes = new Map([...drawn, ...all.filter(({ id }) => id === undefined)].map(({ code }, index) => [code, hasNumbers ? code : index + 1] as const));
  const hasMissing = drawn.length < all.length;

  const title = nameOfFont(font, descriptor).replace(PART, '');
  const made = program instanceof TrueType ? program.with(drawn.map(({ id }) => id), { names: drawn.map(({ code }) => nameOfLetter(meanings?.(code))), hasMissing })
    : program.with(drawn.map(({ code, id }) => ({ id, cid: codes.get(code)!, name: `g${codes.get(code)!}` })), { title, hasMissing });
  const tagged = withTag(title, made.bytes);
  const widthOf = widthsByNumber(own);
  const result = context.obj({
    Type: 'Font', Subtype: program instanceof TrueType ? 'CIDFontType2' : 'CIDFontType0', BaseFont: tagged, CIDSystemInfo: collection,
    W: byNumber(codes, (code) => [widthOf(code)]), ...(isVertical && { W2: byNumber(codes, heightsByNumber(own, widthOf)) }),
  });
  if (program instanceof TrueType) result.set(name('CIDToGIDMap'), hasNumbers ? mapOf(context, drawn.map(({ code }) => code)) : name('Identity'));
  result.set(DESCRIPTOR, descriptorOf(context, descriptor, { title: tagged, flags: numberIn(descriptor.lookup(name('Flags'))) ?? 4, ...made, program, isComposite: true }));
  const main = context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: tagged, Encoding: isVertical ? 'Identity-V' : 'Identity-H', DescendantFonts: [context.register(result)] });
  if (meanings || !hasNumbers) {
    main.set(name('ToUnicode'), tableOf(context, all.map(({ code, id }) => [codes.get(code)!, meanings?.(code) || unsaid(program, id, widthOf(code))] as const), 2));
  }
  return { font: main, codes };
}

/** Which letter of the font file there is for each of these numbers, in this order from the first letter on. */
function mapOf(context: PDFContext, codes: number[]): PDFRef {
  const map = new Uint8Array((Math.max(0, ...codes) + 1) * 2);
  for (const [index, code] of codes.entries()) map.set([(index + 1) >> 8, index + 1], code * 2);
  return context.register(context.flateStream(map));
}

/** What belongs to each letter, as fonts list it: the first number, and then what all those have that come one after the other. */
function byNumber(codes: ReadonlyMap<number, number>, of: (code: number) => number[]): (number | number[])[] {
  const list: (number | number[])[] = [];
  let next = -1;
  for (const [code, own] of codes) {
    if (own !== next) list.push(own, []);
    (list.at(-1) as number[]).push(...of(code));
    next = own + 1;
  }
  return list;
}

function findByMap(font: PDFDict, program: TrueType): (code: number) => number | undefined {
  const map = font.lookup(name('CIDToGIDMap'));
  const ids = map instanceof PDFRawStream ? unpacked(map) : undefined;
  return (code) => {
    const id = ids ? ids[code * 2]! * 256 + ids[code * 2 + 1]! : code;
    // Behind the end of the list there is nothing.
    return id < program.count ? id : undefined;
  };
}

function findByNumber(program: Cff): (code: number) => number | undefined {
  if (!program.hasNumbers) return (code) => (code < program.count ? code : undefined);
  const ids = new Map(program.names.map((number, id) => [Number(number), id]));
  return (code) => ids.get(code);
}

/** The values that a font lists for its letters: `first [a b …]`, or `first last a`. Each has so many parts. */
function valuesByNumber(list: PDFObject | undefined, parts: number): Map<number, number[]> {
  const found = new Map<number, number[]>();
  const values = listed(list);
  for (let at = 0; at + 1 < values.length;) {
    const [first, second] = [numberIn(values[at]), values[at + 1]];
    if (first === undefined) throw new Error('There is something else among the widths');
    if (second instanceof PDFArray) {
      const own = listed(second).map(numberIn);
      for (let index = 0; index + parts <= own.length; index += parts) found.set(first + index / parts, own.slice(index, index + parts) as number[]);
      at += 2;
    } else {
      const own = values.slice(at + 2, at + 2 + parts).map(numberIn);
      for (let code = first; code <= Math.min(numberIn(second) ?? -1, 0xffff); code++) found.set(code, own as number[]);
      at += 2 + parts;
    }
  }
  return found;
}

function widthsByNumber(font: PDFDict): (code: number) => number {
  const widths = valuesByNumber(font.lookup(name('W')), 1);
  const missing = Math.ceil(numberIn(font.lookup(name('DW'))) ?? 1000);
  return (code) => widths.get(code)?.[0] ?? missing;
}

/** For writing from top to bottom: how far it is to the next letter, and where in a letter the line goes through. */
function heightsByNumber(font: PDFDict, widthOf: (code: number) => number): (code: number) => number[] {
  const heights = valuesByNumber(font.lookup(name('W2')), 3);
  const [top, down] = listed(font.lookup(name('DW2'))).map(numberIn);
  return (code) => heights.get(code) ?? [down ?? -1000, widthOf(code) / 2, top ?? 880];
}

// ------------------------------------------------------------------------- what both have

const numberIn = (value: PDFObject | undefined): number | undefined => (value instanceof PDFNumber ? value.asNumber() : undefined);

function dictIn(dict: PDFDict, key: string): PDFDict {
  const found = dict.lookup(name(key));
  if (!(found instanceof PDFDict)) throw new Error(`This font has no ${key}`);
  return found;
}

function fileIn(descriptor: PDFDict): Uint8Array {
  return unpacked(FONT_FILES.map((key) => descriptor.lookup(key)).find(Boolean));
}

/** A font file, by what is in it. What the document says of its kind does not count, as in pdf.js. */
function programOf(file: Uint8Array): TrueType | Cff | Type1 {
  const start = String.fromCharCode(...file.subarray(0, 4));
  if (start === '\0\x01\0\0' || start === 'true') return new TrueType(file);
  if (start.startsWith('%!')) return new Type1(file);
  return new Cff(start === 'OTTO' ? new TrueType(file).compact : file);
}

/** What a font is called, with the six letters in front that say that it is only a part of one. */
function nameOfFont(font: PDFDict, descriptor: PDFDict): string {
  const called = descriptor.lookup(name('FontName')) ?? font.lookup(BASE_FONT);
  return called instanceof PDFName ? called.decodeText() : '';
}
const PART = /^[A-Z]{6}\+/;

const CONSONANTS = 'BCDFGHJKLMNPQRSTVWXZ';

/**
 * The name of a font with six letters in front that tell this part of it from any other. They are made from what is in it now. Some programs make theirs
 * from the letters too, which were others before. Without a vowel there is no word in them: a name with `BOLD` in it looks bold.
 */
function withTag(title: string, file: Uint8Array): string {
  if (!title) throw new Error('This font has no name');
  const digest = new Digest();
  digest.bytes(file);
  let number = parseInt(String(digest).slice(0, 12), 16);
  const tag = Array.from({ length: 6 }, () => {
    const letter = CONSONANTS[number % 20]!;
    number = Math.floor(number / 20);
    return letter;
  });
  return `${tag.join('')}+${title}`;
}

/** What a description says of the font as such, whichever of its letters are there. */
const OF_FONT = ['FontFamily', 'FontStretch', 'FontWeight', 'ItalicAngle', 'Lang'].map(name);
/** And what some programs count over those that are there, as Ghostscript does. */
const MEASURES = ['Ascent', 'Descent', 'Leading', 'CapHeight', 'XHeight', 'StemV', 'StemH'].map(name);

/** Has a description say the same as another one, as far as it is about these things. */
function saying(keys: PDFName[], old: PDFDict, made: PDFDict): PDFDict {
  for (const key of keys) {
    const value = old.lookup(key);
    if (value) made.set(key, value);
  }
  return made;
}

function descriptorOf(
  context: PDFContext, old: PDFDict, { title, flags, bytes, box, lengths, program, isComposite }: { title: string; flags: number; bytes: Uint8Array; box: Box; lengths?: number[]; program: TrueType | Cff | Type1; isComposite: boolean },
): PDFRef {
  const around = box.map((side, index) => (index < 2 ? Math.floor(side) : Math.ceil(side)));
  // A box that is exactly as large as the letters are was counted over them, and then so was the rest, also what kind of letters they are.
  const said = listed(old.lookup(name('FontBBox'))).map(numberIn);
  // Over thousands of letters that comes to the same as over the whole font, and it would take a second to look.
  const isCounted = program.count < 3000 && program.boxes().some((box) => box.every((side, index) => Math.abs(side - (said[index] ?? NaN)) < 2));
  const descriptor = context.obj({
    Type: 'FontDescriptor', FontName: title, Flags: isCounted ? 4 : flags, FontBBox: around,
    ...(isCounted && { Ascent: around[3], Descent: around[1], CapHeight: around[3], StemV: 0 }),
  });
  saying(isCounted ? OF_FONT : [...OF_FONT, ...MEASURES], old, descriptor);
  if (program instanceof TrueType) descriptor.set(name('FontFile2'), context.register(context.flateStream(bytes, { Length1: bytes.length })));
  else if (lengths) descriptor.set(name('FontFile'), context.register(context.flateStream(bytes, { Length1: lengths[0]!, Length2: lengths[1]!, Length3: lengths[2]! })));
  else descriptor.set(name('FontFile3'), context.register(context.flateStream(bytes, { Subtype: isComposite ? 'CIDFontType0C' : 'Type1C' })));
  return context.register(descriptor);
}
