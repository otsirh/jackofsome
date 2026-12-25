import type { TextWidget } from './types.ts';

/*
 * A text copied from Word, a web page or a chat brings characters along that are not letters. Nobody can see
 * them, so nobody could take them out either: it is done here. The screen, the measuring and the file all get
 * the text from here, so that they agree on what is in it.
 */

/**
 * Signs under codes that no font here has, and the ones that look like them. Word uses private codes for the
 * bullets, boxes and arrows of its Symbol and Wingdings fonts, and a phone has pictures on its keyboard.
 */
const SAME_SIGN: Record<string, string> = {
  '\uf0b7': '•', '\uf09f': '•', '\uf06c': '●', '\uf06d': '○', '\uf0a1': '○', '\uf0a7': '▪', '\uf06e': '■',
  '\uf075': '◆', '\uf077': '◆', '\uf076': '❖', '\uf0d8': '➢', '\uf02d': '–', '\uf04a': '☺', '\uf020': ' ',
  '\uf06f': '☐', '\uf070': '☐', '\uf071': '☐', '\uf072': '☐', '\uf0a8': '☐', '\uf078': '☒', '\uf0fd': '☒', '\uf0fe': '☑',
  '\uf0fc': '✓', '\uf0fb': '✗',
  '\uf0df': '←', '\uf0e0': '→', '\uf0e7': '⬅', '\uf0e8': '➔', '\uf0ef': '⇐', '\uf0f0': '⇒', '\uf0f3': '⇔',
  '✅': '✔', '❌': '✘', '❎': '☒', '⬜': '☐', '⬛': '■', '◻': '☐', '◼': '■', '◽': '▫', '◾': '▪',
  '❏': '☐', '❐': '☐', '❑': '☐', '❒': '☐', '🗸': '✓', '🗹': '☑', '🗴': '✗', '🗶': '✘', '🗵': '☒', '🗷': '☒',
  // Two letters drawn as one, which looks the same as the two. Many a PDF gives it when it is copied from.
  'ﬀ': 'ff',
  // As empty as a space. The Korean ones are as wide as a letter, but only some browsers show it.
  '\u1680': ' ', '\u2800': ' ', '\u3164': '\u3000', '\uffa0': '\u3000',
};
const OTHER_CODES = new RegExp(`[${Object.keys(SAME_SIGN).join('')}]`, 'gu');

/**
 * What a font has nothing to show for: control characters, halves of characters, soft hyphens, the place of a
 * picture. But a selector after a Chinese character says which form of it a name is written with, and a joiner
 * before a picture makes one of several: a family.
 */
const UNSEEN = /(\p{sc=Han}\p{VS}|\u200d\p{Extended_Pictographic})|[\p{Cc}\p{Cs}\p{DI}\p{NChar}\ufff9-\ufffc]/gu;
/** The line break, and what stands for a missing letter in a Korean syllable. */
const KEPT = /[\n\u115f\u1160]/;
/** What joins letters, keeps them apart, or keeps their marks in order. */
const JOINER = /[\u034f\u200c\u200d]/;
/** What turns the direction of the text. */
export const DIRECTION_MARK = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

/** The letters of all but the simplest scripts. Only with them do joiners and direction marks have something to do. */
const NEEDS_STEERING = /(?![\p{sc=Latn}\p{sc=Grek}\p{sc=Cyrl}\p{sc=Hani}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}\p{sc=Zyyy}])\p{L}/u;

/**
 * The text with a meaning given to every character that has one, and without those that have none.
 * `whole` is what the text is a part of: a mark can be in one line because of the letters in another.
 */
export function plainText(text: string, whole = text): string {
  const steered = NEEDS_STEERING.test(whole);
  return text
    .replace(/\r\n?|[\v\f\u0085\u2028\u2029]/g, '\n')
    .replaceAll('\t', '    ')
    .replace(OTHER_CODES, (code) => SAME_SIGN[code]!)
    .replace(UNSEEN, (char, needed?: string) =>
      needed ?? (KEPT.test(char) || (steered && (JOINER.test(char) || DIRECTION_MARK.test(char))) ? char : ''));
}

/** The text as a field of the form can hold it. Where the form counts characters, a tab takes the place of only one. */
export function fieldText({ maxLength, multiline }: Pick<TextWidget, 'maxLength' | 'multiline'>, text: string, whole = text): string {
  const plain = plainText(maxLength > 0 ? text.replaceAll('\t', ' ') : text, whole);
  return multiline ? plain : plain.replace(/\n+$/, '').replaceAll('\n', ' ');
}

/** The characters of a text as a person sees them. One can be several: a flag, a hand with its colour, a family. */
const seenIn = (text: string): string[] =>
  text.match(/\p{RI}{2}|.[\p{M}\p{Emoji_Modifier}]*(?:\u200d.[\p{M}\p{Emoji_Modifier}]*)*/gsu) ?? [];

/** Those that have one of the unknown characters in them. */
export const seenWith = (unknown: string[], text: string): string[] =>
  [...new Set(seenIn(text))].filter((seen) => unknown.some((char) => seen.includes(char)));

/**
 * The characters as a message can name them. In place of one without a look of its own stands its code,
 * set apart so that it keeps its place in an Arabic message, next to the words about it.
 */
export function named(characters: string[], unknownSymbol: (code: string) => string): string {
  const code = (char: string) => `\u2068U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}\u2069`;
  const names = characters.slice(0, 10).map((char) => (/^[\p{Co}\p{Cn}]/u.test(char) ? unknownSymbol(code(char)) : char));
  return [...names, ...(characters.length > 10 ? ['…'] : [])].join(' ');
}

/** The part of a text around a character in it, on one line. In a message of another direction it keeps its own. */
export function around(char: string, text: string): string {
  const start = text.indexOf(char);
  const before = seenIn(text.slice(0, start));
  const after = seenIn(text.slice(start + char.length));
  const part = [before.length > 15 ? '…' : '', ...before.slice(-15), char, ...after.slice(0, 15), after.length > 15 ? '…' : ''];
  return `\u2068${part.join('').replaceAll('\n', ' ')}\u2069`;
}
