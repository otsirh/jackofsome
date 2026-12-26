/**
 * Which font draws which script. The screen and the exported PDF both follow
 * this table, so a character looks the same and is as wide in both.
 */
export type FontId = 'base' | 'arabic' | 'devanagari' | 'sc' | 'jp' | 'kr';

/** With the font that is not fetched but made here, by `marks.ts`. */
export type DrawingFontId = FontId | 'marks';

/** CSS `unicode-range` of what each extra font is for. It is fetched only when such a character shows up. */
export const FONT_RANGES: Record<Exclude<DrawingFontId, 'base'>, string> = {
  marks: 'U+2190-2BFF',
  arabic: 'U+600-6FF, U+750-77F, U+870-8FF, U+FB50-FDFF, U+FE70-FEFE',
  devanagari: 'U+900-97F, U+1CD0-1CFF, U+A8E0-A8FF',
  sc: 'U+2E80-9FFF, U+F900-FAFF, U+FE30-FE4F, U+FF00-FFEF, U+20000-3FFFF',
  jp: 'U+2E80-9FFF, U+F900-FAFF, U+FE30-FE4F, U+FF00-FFEF, U+20000-3FFFF',
  kr: 'U+1100-11FF, U+2E80-9FFF, U+A960-A97F, U+AC00-D7FF, U+F900-FAFF, U+FE30-FE4F, U+FF00-FFEF, U+20000-3FFFF',
};

const ranges = Object.fromEntries(
  Object.entries(FONT_RANGES).map(([id, css]) => [
    id,
    css.split(', ').map((range) => range.slice(2).split('-').map((end) => Number.parseInt(end, 16)) as [number, number]),
  ]),
);

export const inRange = (id: DrawingFontId, code: number): boolean =>
  ranges[id]?.some(([first, last]) => code >= first && code <= last) ?? false;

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
  return ['base', 'marks', 'arabic', 'devanagari', ...cjk];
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
 * would be off the letter, or on the wrong side.
 */
const NEAREST = [
  '\u0655\u06e3\u08cf\u08d3\u0654\u0658\u06dc\u06e7\u06e8\u08ca\u08cb\u08cd\u08ce\u08f3\u0651',
  '\u05c1\u05c2\u05bc\u05bf\u05b9\u05ba\u05b1\u05b2\u05b3\u05b5\u05b6\u05b7\u05b8\u05c7\u05b0\u05b4\u05bb\u05bd',
].join('');
const nearness = (mark: string) => (NEAREST.includes(mark) ? NEAREST.indexOf(mark) : NEAREST.length);

/** Whether text starts from the right, going by its first letter, like `dir="auto"`. */
export const startsRight = (text: string): boolean => /^\P{L}*[\p{sc=Arab}\p{sc=Hebr}]/u.test(text);

const WIDE = /[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}\u3000-\u303f\uff00-\uffef]/u;
const NOT_FIRST = /[\p{M}\p{Pe}\p{Pf}、。，．：；！？・ー々ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ…,.:;!?%]/u;
const NOT_LAST = /[\p{Ps}\p{Pi}]/u;

/**
 * Breaks lines the way browsers do for Chinese, Japanese and Korean, which
 * may break between any two characters. pdf-lib only breaks at spaces.
 */
export function wrapWide(text: string, fits: (line: string) => boolean): string {
  if (!WIDE.test(text)) return text;
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    let line = '';
    let lastBreak = 0;
    let previous = '';
    for (const char of paragraph) {
      const wide = (WIDE.test(previous) || WIDE.test(char)) && !NOT_FIRST.test(char) && !NOT_LAST.test(previous);
      if (line !== '' && char !== ' ' && (previous === ' ' || wide)) lastBreak = line.length;
      line += char;
      previous = char;
      if (lastBreak > 0 && !fits(line.trimEnd())) {
        lines.push(line.slice(0, lastBreak).trimEnd());
        line = line.slice(lastBreak);
        lastBreak = 0;
      }
    }
    return [...lines, line];
  }).join('\n');
}
