/**
 * Which font draws which script. The screen and the exported PDF both follow
 * this table, so a character looks the same and is as wide in both.
 */
export type FontId =
  | 'base' | 'arabic' | IndianFontId | 'thai' | 'lao' | 'khmer' | 'georgian' | 'armenian' | 'ethiopic' | 'symbols' | 'symbols2' | 'math'
  | 'sc' | 'jp' | 'kr';
type IndianFontId = 'devanagari' | 'bengali' | 'gurmukhi' | 'gujarati' | 'tamil' | 'telugu' | 'kannada' | 'malayalam' | 'sinhala';

/** With the font that is not fetched but made here, by `marks.ts`. */
export type DrawingFontId = FontId | 'marks';

/** What the scripts of India have in common: accents of old texts, the end of a sentence, and fractions. */
const INDIAN = 'U+951-952, U+964-965, U+1CD0-1CFF, U+A830-A839, U+A8E0-A8FF';
/** Signs that people write among Chinese, Japanese and Korean letters. All of them are in all three fonts, as wide as a letter. */
const AMONG_CHINESE =
  'U+2160-216B, U+2170-217B, U+2234-2237, U+2266-2267, U+2460-25A9, U+25B1-25B3, U+25B6-25B7, U+25BD, U+25C0-25C1, U+25C7, U+25C9, ' +
  'U+25CE-25D3, U+25EF, U+2600-2603, U+2605-2606, U+260E-260F, U+2661-266E, U+26A0, U+2776-2793';

/**
 * CSS `unicode-range` of what each extra font is for. It is fetched only when such a character shows up. No font is fetched
 * for a sign that it does not have, unless the base font has it. A test holds the ranges of signs to the fonts.
 */
export const FONT_RANGES: Record<Exclude<DrawingFontId, 'base'>, string> = {
  marks: 'U+2196-2199, U+21D0-21D5, U+25C6, U+2610-2612, U+2713-2718, U+2756, U+2794, U+279C, U+27A1-27A2, U+27A4, U+2B05-2B07',
  arabic: 'U+21-40, U+600-6FF, U+750-77F, U+870-8FF, U+FB50-FDFF, U+FE70-FEFE',
  devanagari: `U+900-97F, ${INDIAN}`,
  bengali: `U+980-9FF, ${INDIAN}`,
  gurmukhi: `U+A00-A7F, U+262C, ${INDIAN}`,
  gujarati: `U+A80-AFF, ${INDIAN}`,
  tamil: `U+B80-BFF, ${INDIAN}`,
  telugu: `U+C00-C7F, ${INDIAN}`,
  kannada: `U+C80-CFF, ${INDIAN}`,
  malayalam: `U+D00-D7F, ${INDIAN}`,
  sinhala: `U+D80-DFF, U+111E1-111F4, ${INDIAN}`,
  thai: 'U+E00-E7F',
  lao: 'U+E80-EFF',
  khmer: 'U+1780-17FF, U+19E0-19FF',
  georgian: 'U+10A0-10FF, U+1C90-1CBF, U+2D00-2D2F',
  armenian: 'U+530-58F, U+FB13-FB17',
  ethiopic: 'U+1200-139F, U+22EE, U+2D80-2DDF, U+AB00-AB2F, U+1E7E0-1E7FF',
  symbols:
    'U+2160-2188, U+218A-218B, U+2300-2315, U+231C-2323, U+232C-2335, U+2380-2394, U+2396-239A, U+23BE-23CD, U+23D0-23DB, U+23E2-23E8, ' +
    'U+2460-24FF, U+260A-260D, U+2613, U+2624-262F, U+2638-2653, U+2669-267E, U+2690-269D, U+26A2-26A9, U+26AD-26BC, U+26CE, ' +
    'U+26E2-26FF, U+271D-2721, U+2776-2793',
  symbols2:
    'U+2316, U+2318, U+231A-232B, U+237B, U+237D-237F, U+23CE-23CF, U+23E9-23EA, U+23ED-23EF, U+23F1-2426, U+2440-244A, U+25A2-2704, ' +
    'U+2706-2709, U+270B-2727, U+2729-274B, U+274D, U+274F-2753, U+2757-2775, U+2798-27AF, U+27B1-27BE, U+2800-28FF, U+2B00-2B0D, ' +
    'U+2B12-2B2F, U+2B4D-2B95, U+2B97-2BFD, U+2BFF',
  math: 'U+219A-23B9, U+23DC-23E1, U+27C0-2B4C, U+2BFE',
  sc: `U+2E80-9FFF, U+F900-FAFF, U+FE30-FE4F, U+FF00-FFEF, U+20000-3FFFF, ${AMONG_CHINESE}`,
  jp: `U+2E80-9FFF, U+F900-FAFF, U+FE30-FE4F, U+FF00-FFEF, U+20000-3FFFF, ${AMONG_CHINESE}`,
  kr: `U+1100-11FF, U+2E80-9FFF, U+A960-A97F, U+AC00-D7FF, U+F900-FAFF, U+FE30-FE4F, U+FF00-FFEF, U+20000-3FFFF, ${AMONG_CHINESE}`,
};

const ranges = Object.fromEntries(
  Object.entries(FONT_RANGES).map(([id, css]) => [
    id,
    css.split(', ').map((range) => range.slice(2).split('-').map((end) => Number.parseInt(end, 16)) as [first: number, last?: number]),
  ]),
);

export const inRange = (id: DrawingFontId, code: number): boolean =>
  ranges[id]?.some(([first, last = first]) => code >= first && code <= last) ?? false;

/** Numbers and signs, which belong to no script. The base font has some of them, but none of the letters that the others are for. */
export const SIGN = /[!-@\u2160-\u2bff]/;

const INDIAN_FONTS: IndianFontId[] = ['devanagari', 'bengali', 'gurmukhi', 'gujarati', 'tamil', 'telugu', 'kannada', 'malayalam', 'sinhala'];
/** Any but the signs that these scripts have in common. */
const INDIAN_LETTER = /(?![\u0951\u0952\u0964\u0965])[\u0900-\u0dff]/;
const CHINESE_LETTER = /[\p{sc=Hani}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]/u;

/**
 * Fonts in the order they are tried. Chinese, Japanese and Korean share
 * characters but draw them differently, so the rest of the text decides,
 * and then the language of the interface.
 */
export function fontOrder(text: string, lang: string): DrawingFontId[] {
  let cjk: FontId[] = ['sc', 'jp', 'kr'];
  if (/\p{sc=Hangul}/u.test(text)) cjk = ['kr', 'jp', 'sc'];
  else if (/[\p{sc=Hira}\p{sc=Kana}]/u.test(text) || lang === 'ja') cjk = ['jp', 'sc', 'kr'];
  else if (lang === 'ko') cjk = ['kr', 'sc', 'jp'];
  // Several fonts have the same signs. They are taken from the one that the letters of the text need anyway.
  const letter = INDIAN_LETTER.exec(text)?.[0].charCodeAt(0) ?? 0;
  const ofLetters = [...INDIAN_FONTS.filter((id) => inRange(id, letter)), ...(CHINESE_LETTER.test(text) ? cjk : [])];
  // Where the font changes, Firefox takes a line from the right for finished, and gives its words back in the order they are
  // drawn. So numbers among Arabic words are taken from the font of the words, or nobody would find the two together.
  const ofNumbers: FontId[] = /^\P{L}*\p{sc=Arab}/u.test(text) ? ['arabic'] : [];
  return [...new Set<DrawingFontId>([
    ...ofNumbers, 'base', 'marks', ...ofLetters, 'arabic', ...INDIAN_FONTS, 'thai', 'lao', 'khmer', 'georgian', 'armenian', 'ethiopic',
    'symbols', 'symbols2', 'math', ...cjk,
  ])];
}

/**
 * Letters and accents in the form fonts expect, as browsers prepare them.
 * Chinese characters are left alone: normalizing them would swap some variants used in names.
 */
export const compose = (text: string): string =>
  text
    .replace(/[^\u2e80-\ufaff\u{20000}-\u{3ffff}]+/gu, (part) => part.normalize('NFC'))
    // One of these marks is there to keep those on its two sides in their order: U+034F.
    .replace(/[^\P{M}\u034f]{2,}/gu, (marks) => [...marks].sort((a, b) => nearness(a) - nearness(b)).join(''));

/**
 * The marks that belong nearer to their letter than any other, the nearest first. Unicode has another order, and fonts
 * go by this one (for Arabic, https://www.unicode.org/reports/tr53/). A vowel belongs on top of the mark that doubles a
 * letter: the other way round it reads as another vowel. A dot in a Hebrew letter or beside it makes another letter of
 * it, and the font has one shape for the two, but finds it only if the dot comes before the vowels. By itself the dot
 * would be off the letter, or on the wrong side. Below a Thai letter, a vowel stands above the dot.
 */
const NEAREST = [
  '\u0655\u06e3\u08cf\u08d3\u0654\u0658\u06dc\u06e7\u06e8\u08ca\u08cb\u08cd\u08ce\u08f3\u0651',
  '\u05c1\u05c2\u05bc\u05bf\u05b9\u05ba\u05b1\u05b2\u05b3\u05b5\u05b6\u05b7\u05b8\u05c7\u05b0\u05b4\u05bb\u05bd',
  '\u0e38\u0e39',
].join('');
const nearness = (mark: string) => (NEAREST.includes(mark) ? NEAREST.indexOf(mark) : NEAREST.length);

/** Whether text starts from the right, going by its first letter, like `dir="auto"`. */
export const startsRight = (text: string): boolean => /^\P{L}*[\p{sc=Arab}\p{sc=Hebr}]/u.test(text);
