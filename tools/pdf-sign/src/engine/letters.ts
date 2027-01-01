/*
 * What people count as one letter can be several characters: with its accents, with the vowel signs of the scripts of India,
 * or with the letters that it is drawn in one shape with there. A field that has a cell for each letter goes by this, on the
 * screen and in the file. `Intl.Segmenter` does nearly the same, but not every browser has it, and they do not agree on what
 * is joined in India.
 */

/** Joins letters, keeps them apart or turns the direction of the text, and takes no room. */
export const STEERING = '\\u200c\\u200d\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069';
/**
 * What is never a letter by itself: accents and other signs on a letter, the color of a hand, the vowel in Thai and Lao that
 * is a sign and a letter in one, and the rest of a Korean syllable that is written in parts.
 */
export const ATTACHED = `\\p{M}\\p{Emoji_Modifier}${STEERING}\\u0e33\\u0eb3\\u1160-\\u11ff\\ud7b0-\\ud7fb`;

/**
 * The signs that join a letter to the next one, each with what has to stand between the two. In Sinhala it takes a joiner.
 * In Malayalam a joiner is how some write the letters that have no vowel, and these stand by themselves.
 */
export const JOINING: [signs: string, between: '' | '\u200d' | '\u200d?'][] = [
  ['\\u094d\\u09cd\\u0a4d\\u0acd\\u0c4d\\u0ccd\\u17d2', '\u200d?'], ['\\u0d4d', ''], ['\\u0dca', '\u200d'],
];
/** The letters that these signs can join to the one before: the consonants of these scripts. */
export const JOINED = [
  '\\u0915-\\u0939\\u0958-\\u095f\\u0978-\\u097f', '\\u0995-\\u09b9\\u09dc-\\u09df\\u09f0\\u09f1', '\\u0a15-\\u0a39\\u0a59-\\u0a5e',
  '\\u0a95-\\u0ab9\\u0af9', '\\u0c15-\\u0c39\\u0c58-\\u0c5a', '\\u0c95-\\u0cb9\\u0cdd\\u0cde', '\\u0d15-\\u0d3a', '\\u0d9a-\\u0dc6', '\\u1780-\\u17b3',
].join('');
/** In Tamil the sign only takes the vowel away. But these are one letter there. */
export const ONE_IN_TAMIL = ['\u0b95\u0bcd\u0bb7', '\u0bb8\u0bcd\u0bb0\u0bc0', '\u0bb6\u0bcd\u0bb0\u0bc0'];
/** The vowel in Thai and Lao once more, in two characters, with what can stand between them. */
export const IN_TWO: [sign: string, between: string, letter: string][] = [['\\u0e4d', '\\u0e48-\\u0e4b', '\\u0e32'], ['\\u0ecd', '\\u0ec8-\\u0ecb', '\\u0eb2']];

/**
 * An expression that repeats without a bound fails in a text of some millions, and one that finds nothing at the end of them
 * starts anew at each. So a letter is gone through in pieces of no more than this. No real one has more than one piece.
 */
const PIECE = '{1,100}';
/** What can stand before the first letter of a text. Before any other one it belongs to the letter that it follows. */
const LEADING = new RegExp(`[${STEERING}]${PIECE}`, 'uy');
const BASE = new RegExp(`\\p{RI}{2}|${ONE_IN_TAMIL.join('|')}|[^${STEERING}]`, 'uy');
const REST = new RegExp(`(?:${[
  `[${ATTACHED}]`,
  `(?:${JOINING.map(([signs, between]) => `(?<=[${signs}]${between})`).join('|')})[${JOINED}]`,
  ...IN_TWO.map(([sign, between, letter]) => `(?<=${sign}[${between}]?)${letter}`),
  '(?<=\\u200d)\\p{Extended_Pictographic}',
].join('|')})${PIECE}`, 'uy');

/** Where the last of these pieces ends that follow each other from here on. */
function endOf(piece: RegExp, text: string, start: number): number {
  let end = start;
  for (piece.lastIndex = start; piece.test(text);) end = piece.lastIndex;
  return end;
}

/**
 * The letters of a text as a person counts them, or the first ones up to so many. All of the text is in one of them, but where
 * it has none: what only steers it is no letter by itself.
 */
export function lettersIn(text: string, most = Infinity): string[] {
  const letters: string[] = [];
  let start = 0;
  BASE.lastIndex = endOf(LEADING, text, start);
  while (letters.length < most && BASE.test(text)) {
    const end = endOf(REST, text, BASE.lastIndex);
    letters.push(text.slice(start, end));
    start = BASE.lastIndex = end;
  }
  return letters;
}
