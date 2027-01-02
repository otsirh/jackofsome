import { PDFArray, PDFDict, PDFName, PDFNumber, type PDFObject } from '@cantoo/pdf-lib';
import { NAMED } from '../named.ts';

/**
 * The names of letters that every font of this kind knows by a number, from 1 on (Adobe Technical Note 5176, appendix A). Those
 * after them, for small capitals and old figures, have no character of their own.
 */
export const STANDARD_NAMES = `
  space exclam quotedbl numbersign dollar percent ampersand quoteright parenleft parenright asterisk plus comma hyphen
  period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D
  E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore quoteleft a b c
  d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde exclamdown cent sterling fraction
  yen florin section currency quotesingle quotedblleft guillemotleft guilsinglleft guilsinglright fi fl endash dagger
  daggerdbl periodcentered paragraph bullet quotesinglbase quotedblbase quotedblright guillemotright ellipsis
  perthousand questiondown grave acute circumflex tilde macron breve dotaccent dieresis ring cedilla hungarumlaut ogonek
  caron emdash AE ordfeminine Lslash Oslash OE ordmasculine ae dotlessi lslash oslash oe germandbls onesuperior
  logicalnot mu trademark Eth onehalf plusminus Thorn onequarter divide brokenbar degree thorn threequarters twosuperior
  registered minus eth multiply threesuperior copyright Aacute Acircumflex Adieresis Agrave Aring Atilde Ccedilla Eacute
  Ecircumflex Edieresis Egrave Iacute Icircumflex Idieresis Igrave Ntilde Oacute Ocircumflex Odieresis Ograve Otilde
  Scaron Uacute Ucircumflex Udieresis Ugrave Yacute Ydieresis Zcaron aacute acircumflex adieresis agrave aring atilde
  ccedilla eacute ecircumflex edieresis egrave iacute icircumflex idieresis igrave ntilde oacute ocircumflex odieresis
  ograve otilde scaron uacute ucircumflex udieresis ugrave yacute ydieresis zcaron
`.trim().split(/\s+/);
/** What they stand for, one character each. */
const LETTERS = ' !"#$%&’()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_‘abcdefghijklmnopqrstuvwxyz{|}~¡¢£⁄¥ƒ§¤\'“«‹›ﬁﬂ–†‡·¶•‚„”»…‰¿`´ˆ˜¯˘˙¨˚¸˝˛ˇ—ÆªŁØŒºæıłøœß¹¬µ™Ð½±Þ¼÷¦°þ¾²®\u2212ð×³©ÁÂÄÀÅÃÇÉÊËÈÍÎÏÌÑÓÔÖÒÕŠÚÛÜÙÝŸŽáâäàåãçéêëèíîïìñóôöòõšúûüùýÿž';
/** More of them, that the old encodings of Windows and of the Mac have. */
const MORE: Readonly<Record<string, string>> = {
  Euro: '€', notequal: '≠', infinity: '∞', lessequal: '≤', greaterequal: '≥', partialdiff: '∂', summation: '∑', product: '∏', pi: 'π', integral: '∫',
  Omega: '\u2126', radical: '√', approxequal: '≈', Delta: '\u2206', lozenge: '◊', apple: '\uf8ff',
};
/** And those that the fonts of TeX have besides, for texts and for what is usual in formulas. */
export const IN_TEX: Readonly<Record<string, string>> = {
  ff: 'ﬀ', ffi: 'ﬃ', ffl: 'ﬄ', Gamma: 'Γ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', nu: 'ν', xi: 'ξ',
  rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', theta1: 'ϑ', phi1: 'ϕ', sigma1: 'ς', omega1: 'ϖ',
  arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', element: '∈', universal: '∀', existential: '∃', similar: '∼', proportional: '∝',
  union: '∪', intersection: '∩', logicaland: '∧', logicalor: '∨', equivalence: '≡', asteriskmath: '∗',
};

const LATIN = [...STANDARD_NAMES.map((name, index): [string, string] => [name, LETTERS[index]!]), ...Object.entries(MORE), ...Object.entries(IN_TEX)];
/** The letters of Bulgarian, Russian and their neighbours have a number for a name, from this one on, and the small ones 48 more. */
const CYRILLIC = ([[10017, 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯҐЂЃЄЅІЇЈЉЊЋЌЎ'], [10145, 'ЏѢѲѴ']] as const).flatMap(([first, letters]) => Array.from(letters, (letter, index): [string, string][] => [
  [`afii${first + index}`, letter], [`afii${first + index + 48}`, letter.toLowerCase()],
]).flat());

const LETTER_OF: ReadonlyMap<string, string> = new Map([...NAMED, ...LATIN, ...CYRILLIC, ['afii61352', '№']]);
const NAME_OF: ReadonlyMap<string, string> = new Map(LATIN.map(([name, letter]) => [letter, name]));

/** Names with a number of which readers believe that it says which letter it is. In some fonts it only says how many there were before. */
const NUMBERED = /^(?:G[\da-f]{2}|g[\da-f]{4}|c\d{2,3}|H\d{5}|SF\d{6})$/i;

/** What fonts call the letter that this text is, if it is one that the old encodings have or the fonts of TeX. */
export const nameOfLetter = (text: string | undefined): string | undefined => (text === undefined ? undefined : NAME_OF.get(text));

/** The character that the name of a letter stands for, as far as it is one of these, or says so itself. */
export function letterNamed(name: string): string | undefined {
  if (NUMBERED.test(name)) throw new Error(`It may be that ${name} says which letter it is, or not`);
  const [, number] = /^u(?:ni)?([\dA-F]{4}|[\dA-F]{5,6})$/.exec(name) ?? [];
  const code = number && (number.length === 4 || !name.startsWith('uni')) ? parseInt(number, 16) : 0;
  return LETTER_OF.get(name) ?? (code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : undefined);
}

/**
 * Whether a name says something of the letter itself. Many programs number the letters, `g12`, by the order in which a document
 * uses them. The numbers in `uni0416` and `afii10024` are those of the letter, in any document.
 */
export const isTelling = (name: string): boolean => /^(?:[A-Za-z]+(?:[._][A-Za-z_]+)*|uni(?:[\dA-F]{4})+|u[\dA-F]{4,6}|afii\d{5})$/.test(name);

/** Whether a name only counts the shapes, as `g12`, `a65` and `G1F` do. `markUnnamed` tells them apart in the same way. */
export const isNumber = (name: string): boolean => /\d|^G[\dA-F]{2}$/.test(name) && !/^(uni|u|afii)[\dA-F]{4}/.test(name);

/** Where the standard encoding has the letters: from this code to that one those with the numbers from this one on. */
const STANDARD_RUNS = [
  [32, 126, 1], [161, 175, 96], [177, 180, 111], [182, 189, 115], [191, 191, 123], [193, 200, 124], [202, 203, 132], [205, 208, 134],
  [225, 225, 138], [227, 227, 139], [232, 235, 140], [241, 241, 144], [245, 245, 145], [248, 251, 146],
] as const;

/** The names of the letters by their codes, for each encoding that a font can just name. */
const ENCODINGS: Readonly<Record<string, readonly (string | undefined)[]>> = {
  StandardEncoding: codes((code) => {
    const run = STANDARD_RUNS.find(([from, to]) => code >= from && code <= to);
    return run && STANDARD_NAMES[run[2] + code - run[0] - 1];
  }),
  WinAnsiEncoding: fromDecoder('windows-1252', (code) => ({ 127: 'bullet', 129: 'bullet', 141: 'bullet', 143: 'bullet', 144: 'bullet', 157: 'bullet', 160: 'space', 173: 'hyphen' })[code]),
  MacRomanEncoding: fromDecoder('macintosh', (code) => ({ 189: 'Omega', 198: 'Delta', 202: 'space', 219: 'currency' })[code]),
};

function codes<T>(of: (code: number) => T): T[] {
  return Array.from({ length: 256 }, (_, code) => of(code));
}
/** As the browser reads such texts, but for the codes where a PDF has something else. */
function fromDecoder(label: string, otherwise: (code: number) => string | undefined): (string | undefined)[] {
  const letters = new TextDecoder(label).decode(Uint8Array.from({ length: 256 }, (_, code) => code));
  return codes((code) => otherwise(code) ?? (code < 32 ? undefined : NAME_OF.get(letters[code]!)));
}
export const nameIn = (encoding: string, code: number): string | undefined => ENCODINGS[encoding]?.[code];
export const standardName = (code: number): string | undefined => nameIn('StandardEncoding', code);
/** The code that an old Mac has for a character. */
export function codeOnMac(letter: string | undefined): number | undefined {
  const code = letter === undefined ? -1 : ENCODINGS.MacRomanEncoding!.indexOf(NAME_OF.get(letter));
  return code > 0 ? code : undefined;
}

/** How a font with one byte for each letter says which letter a byte stands for. */
export interface Encoding {
  /** The one that it names, if it is one that readers know. */
  base?: string;
  /** The names that it gives to single codes. */
  own: ReadonlyMap<number, string>;
  /** The name for a code by these two, if they have one. */
  nameOf: (code: number) => string | undefined;
}

/** Reads what a font says of its codes, as pdf.js does. Throws if there is something in it that nobody can make sense of. */
export function encodingOf(font: PDFDict): Encoding {
  const said = font.lookup(PDFName.of('Encoding'));
  const named = said instanceof PDFDict ? said.lookup(PDFName.of('BaseEncoding')) : said;
  const base = ['WinAnsiEncoding', 'MacRomanEncoding'].find((one) => named === PDFName.of(one));
  if (named === PDFName.of('MacExpertEncoding')) throw new Error('This encoding has small capitals and old figures');
  const own = new Map<number, string>();
  const differences = said instanceof PDFDict ? said.lookup(PDFName.of('Differences')) : undefined;
  let code = 0;
  for (const entry of listed(differences)) {
    if (entry instanceof PDFNumber) code = entry.asNumber();
    else if (entry instanceof PDFName) own.set(code++, entry.decodeText());
    else throw new Error('There is something else among the names of the letters');
  }
  return { base, own, nameOf: (code) => own.get(code) ?? (base ? ENCODINGS[base]![code] : undefined) };
}

/** What is in a list, with what the references in it lead to. Nothing, if it is none. */
export const listed = (list: PDFObject | undefined): (PDFObject | undefined)[] => (list instanceof PDFArray ? list.asArray().map((_, index) => list.lookup(index)) : []);
