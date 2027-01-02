import { orHalf } from './half.ts';
import { useLang, useMessages, type Lang } from './i18n.ts';
import type { Texts } from './locales/en.ts';
import { messages } from './messages.ts';
import { setApart } from './Sentence.tsx';

/*
 * Characters that are not what they seem: nobody can see them, or they look like others. Because of them two texts differ
 * that look the same, and a program turns down a text that looks right.
 */

const NOTHING_TO_SHOW = String.raw`\0-\x08\n-\x1f\x7f-\x9f\u2028\u2029\ufff9-\ufffc\p{DI}\p{NChar}`;
/**
 * A character that has nothing to show, for a regular expression with the flag `u`: a control character, a soft hyphen, a space
 * without any width, a mark that turns the direction, half of a character, the place of a picture.
 */
export const UNSEEN = orHalf(NOTHING_TO_SHOW);
/** What is as empty as an ordinary space, but another character. This is for the brackets of a regular expression. */
export const BLANK = String.raw`\t\xa0\u1680\u2000-\u200a\u202f\u205f\u2800\u3000`;
/** Either of the two, for a regular expression with the flag `u`. */
export const BLANK_OR_UNSEEN = orHalf(BLANK + NOTHING_TO_SHOW);

/**
 * Letters and signs, each with those that are taken for it. Here is what a keyboard, a word processor or a swindler puts into
 * a text, and never two letters of one language for the same one: a change from one to the other is a change like any.
 */
const ALIKE: Record<string, string> = {
  // The Cyrillic ones first, then Greek, Armenian, and the Latin ones that stand for sounds.
  A: 'АΑ', B: 'ВΒ', C: 'СϹ', E: 'ЕΕ', H: 'НΗ', I: 'ІΙ', J: 'Ј', K: 'КΚ', M: 'МΜ', N: 'Ν', O: 'ОΟՕ', P: 'РΡ', Q: 'Ԛ', S: 'ЅՏ',
  T: 'ТΤ', U: 'Ս', W: 'Ԝ', X: 'ХΧ', Y: 'УΥ', Z: 'Ζ', 3: 'З',
  a: 'аαɑ', c: 'сϲ', e: 'е', g: 'ցɡ', h: 'һհ', i: 'іι', j: 'јϳ', n: 'ո', o: 'оοօ', p: 'рρ', q: 'ԛ', s: 'ѕ', u: 'υս', v: 'ѵν',
  w: 'ԝ', x: 'х×', y: 'уγ', ß: 'β', Đ: 'Ð',
  // Mathematics has signs of its own for some Greek letters, and a Mac types those.
  Δ: '∆', Σ: '∑', Π: '∏', μ: 'µ',
  // What a Persian keyboard has for the letters and digits of Arabic.
  ي: 'ی', ك: 'ک', ه: 'ھ', '٠': '۰', '١': '۱', '٢': '۲', '٣': '۳', '٧': '۷', '٨': '۸', '٩': '۹',
  // Japanese letters and Chinese characters, and the one letter that the two alphabets of Japanese have in common.
  口: 'ロ', 二: 'ニ', 力: 'カ', 夕: 'タ', 卜: 'ト', 工: 'エ', 八: 'ハ', 一: 'ー', ヘ: 'へ',
  // Not the quotation marks that Word makes of straight ones: those are told apart at a glance.
  '-': '‐‑‒–−⁃', '—': '―', '’': 'ʼ', '‘': 'ʻ', '‛': 'ʽ', '′': 'ʹ', '″': 'ʺ', ':': 'ः։׃ː∶꞉', ',': '‚٫', '/': '⁄∕', '|': '।ǀ∣', '~': '∼〜', '!': 'ǃ', '*': '∗',
  '°': 'º˚', '‖': '∥',
  // Romanian letters have a comma below. Old keyboards had only those with a cedilla.
  '\u0326': '\u0327',
};
const LOOKS = new Map(Object.entries(ALIKE).flatMap(([plain, others]) => Array.from(others, (other) => [other, plain] as const)));

const TAKEN_FOR_OTHERS = new RegExp(`[${[...LOOKS.keys()].join('')}]`, 'gu');
/**
 * Other forms of the same characters: Roman numbers and Chinese radicals that are one sign, letters drawn as one, the shapes
 * of Arabic letters inside a word, and wide and narrow ones. The rules of Unicode take a raised digit for another form of the
 * digit as well, but m² is not m2.
 */
const FORMS = String.raw`\u2160-\u217f\u2f00-\u2fd5\ufb00-\ufbff\ufe50-\ufe6b\ufe80-\ufefc\uff01-\uffdc\uffe0-\uffe2\uffe4-\uffee`;
const NOT_PLAIN = new RegExp(`([${BLANK}])|(${UNSEEN})|[${FORMS}]`, 'gu');

/** Two texts have the same look if a reader could not tell them apart. It is for comparing only: a text is shown as it is. */
export function lookOf(text: string): string {
  if (/^[ -~]*$/.test(text)) return text;
  return text
    .replace(NOT_PLAIN, (character, blank, unseen) => (blank ? ' ' : unseen ? '' : character.normalize('NFKD')))
    // Letters are taken for others whatever accents they have.
    .normalize('NFD')
    .replace(TAKEN_FOR_OTHERS, (letter) => LOOKS.get(letter)!)
    .normalize('NFC');
}

/**
 * Unicode puts another character in the place of these when it puts letters together: a semicolon for the Greek question mark,
 * the letter for a sign of physics, and for some Chinese characters that Japanese names are written with a more common one.
 */
const REPLACED = /([\u0374\u037e\u0387\u1fbe\u1fef\u1ffd\u2000\u2001\u2126\u212a\u212b\u2329\u232a\uf900-\ufad9\u{2f800}-\u{2fa1d}])/u;

/**
 * The text with each letter in one piece where there is one: "й" and not "и" with a breve after it. A Mac, a PDF and Windows
 * differ in that, and to everybody who reads them the two are the same letter.
 */
export function composed(text: string): string {
  const all = text.normalize('NFC');
  if (all === text) return text;
  return text.split(REPLACED).map((part, index) => (index % 2 === 1 ? part : part.normalize('NFC'))).join('');
}

/** Those whose letters are taken for each other, by their codes in ISO 15924. */
const ALPHABETS = ['Latn', 'Cyrl', 'Grek', 'Armn', 'Hani', 'Hira', 'Kana'] as const;
export type Alphabet = (typeof ALPHABETS)[number];
const LETTERS = ALPHABETS.map((alphabet) => [alphabet, new RegExp(`\\p{sc=${alphabet}}`, 'u')] as const);

export const alphabetOf = (letter: string): Alphabet | undefined => LETTERS.find(([, own]) => own.test(letter))?.[0];

/** Whether another alphabet has a letter that looks the same as this one. */
export function hasDouble(letter: string): boolean {
  const own = lookOf(letter);
  return [own, ...(ALIKE[own] ?? '')].some((other) => ![undefined, alphabetOf(letter)].includes(alphabetOf(other)));
}

/** What there is to say about a character. `other` is for one that only looks like another. */
export type Kind = 'tab' | 'noBreak' | 'space' | 'unseen' | 'wide' | 'narrow' | Alphabet | 'other';

const IS_BLANK = new RegExp(`^[${BLANK}]`, 'u');
const IS_UNSEEN = new RegExp(`^${UNSEEN}`, 'u');

/** What a character is that cannot be seen, or that could be taken for `like`. Null if it is just what it looks like. */
export function kindOf(character: string, like: string): Kind | null {
  if (character === '\t') return 'tab';
  if (/[\xa0\u202f]/.test(character)) return 'noBreak';
  if (IS_BLANK.test(character)) return 'space';
  if (IS_UNSEEN.test(character)) return 'unseen';
  if (/[\uff01-\uff60\uffe0-\uffe6]/.test(character)) return 'wide';
  if (/[\uff61-\uffdc\uffe8-\uffee]/.test(character)) return 'narrow';
  const alphabet = alphabetOf(character);
  if (alphabet && alphabet !== alphabetOf(like)) return alphabet;
  // Of two forms of a letter only the unusual one needs a name.
  const isPlain = lookOf(character) === character || (/\p{L}/u.test(character) && like.normalize('NFKC').includes(character));
  return isPlain ? null : 'other';
}

/** The number of a character in Unicode, by which it can be looked up. It is set apart, to stay in one piece in an Arabic sentence. */
export const codeOf = (character: string): string => setApart(`U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`);

const alphabetNames = new Map<Lang, Intl.DisplayNames>();

/** What to call a character: a name where people have one for it, and its number where they would need that to look it up. */
export function nameOf(character: string, kind: Kind, lang: Lang, { characters: t }: Pick<Texts, 'characters'>): string {
  switch (kind) {
    case 'noBreak': case 'space': case 'unseen': case 'other': return t[kind](codeOf(character));
    case 'tab': case 'wide': case 'narrow': return t[kind];
  }
  let names = alphabetNames.get(lang);
  if (!names) alphabetNames.set(lang, (names = new Intl.DisplayNames(lang, { type: 'script' })));
  return names.of(kind)!;
}

export function useNameOf(): (character: string, kind: Kind) => string {
  const lang = useLang();
  const t = useMessages(messages);
  return (character, kind) => nameOf(character, kind, lang, t);
}
