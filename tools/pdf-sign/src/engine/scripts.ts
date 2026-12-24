/**
 * Which font draws which script. The screen and the exported PDF both follow
 * this table, so a character looks the same and is as wide in both.
 */
export type FontId = 'base' | 'arabic' | 'devanagari' | 'sc' | 'jp' | 'kr';

/** CSS `unicode-range` of what each extra font is for. It is fetched only when such a character shows up. */
export const FONT_RANGES: Record<Exclude<FontId, 'base'>, string> = {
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

export const inRange = (id: FontId, code: number): boolean =>
  ranges[id]?.some(([first, last]) => code >= first && code <= last) ?? false;

/**
 * Fonts in the order they are tried. Chinese, Japanese and Korean share
 * characters but draw them differently, so the rest of the text decides,
 * and then the language of the interface.
 */
export function fontOrder(text: string, lang: string): FontId[] {
  let cjk: FontId[] = ['sc', 'jp', 'kr'];
  if (/\p{sc=Hangul}/u.test(text)) cjk = ['kr', 'jp', 'sc'];
  else if (/[\p{sc=Hira}\p{sc=Kana}]/u.test(text) || lang === 'ja') cjk = ['jp', 'sc', 'kr'];
  else if (lang === 'ko') cjk = ['kr', 'sc', 'jp'];
  return ['base', 'arabic', 'devanagari', ...cjk];
}

/** Characters that steer the text but draw nothing: direction marks, variation selectors, BOM. */
export const INVISIBLE = /[\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufe00-\ufe0f\ufeff]/;

/**
 * Letters and accents in the form fonts expect, as browsers prepare them.
 * Chinese characters are left alone: normalizing them would swap some variants used in names.
 */
export const compose = (text: string): string =>
  text
    .replace(/[^\u2e80-\u{3ffff}]+/gu, (part) => part.normalize('NFC'))
    // A vowel mark belongs on top of the doubling mark. The other way round it reads as another vowel.
    .replace(/[\u064b-\u0655\u0670]{2,}/g, (marks) =>
      [...marks].sort((a, b) => markRank(a) - markRank(b)).join(''));
const markRank = (mark: string) => (/[\u0654\u0655]/.test(mark) ? 0 : mark === '\u0651' ? 1 : 2);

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
