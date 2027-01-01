import { BLANK, FROM_RIGHT, setApart, UNSEEN } from '@jackofsome/kit';
import { beginning } from './beginning.ts';

/**
 * What nobody can see in a key, or would take for an ordinary space. Some of it belongs to the letters beside it and is all
 * right there: what parts two letters of Persian, what joins an emoji, the wide space between two words of Japanese.
 */
const HIDDEN = new RegExp(String.raw`[${BLANK}${UNSEEN}](?<![^\0-\x7f](?:\p{M}|[\u200c\u200d\u3000](?=[^\0-\x7f]))|\ufe0f(?=\u20e3))`, 'gu');
/** What JSON writes for a character that cannot stand between quotes as it is, such as `\n`, or for several in a row. */
export const ESCAPES = /(?:\\(?:u[\da-f]{4}|.))+/gisu;
/** So many letters of a key are enough to know it by. */
const MOST = 100;

/** A key as it can stand in JSON, with a code for everything that is hidden in it. */
const written = (key: string): string =>
  JSON.stringify(key).replace(HIDDEN, (hidden) => hidden.split('').map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`).join(''));

/**
 * What to call a key: by itself, or by what JSON writes for it if a person could not see all of it. One that begins with a
 * quotation mark would look like such a name, and gets one too.
 */
export const nameOf = (key: string): string =>
  (key === '' || key.startsWith('"') || key.trim() !== key || key.search(HIDDEN) !== -1 ? written(key) : key);

/** What to call it on a button or in a sentence. There the end of a very long one would only be in the way. */
export function shortNameOf(key: string): string {
  const start = beginning(key, MOST);
  return nameOf(start === key ? key : `${start}…`);
}

/** The same, set apart for a `<Sentence>`. In an Arabic name an escape is still read from the left, or `\n` would look like `n\`. */
export function inSentence(key: string): string {
  const name = shortNameOf(key);
  return setApart(name.startsWith('"') && FROM_RIGHT.test(name) ? name.replace(ESCAPES, '\u200e$&\u200e') : name);
}

/** Several of them in a sentence. Nobody reads hundreds, and the mark at the end says that there are more. */
export const inList = (keys: string[], most = 10): string =>
  [...keys.slice(0, most).map(inSentence), ...(keys.length > most ? ['…'] : [])].join(', ');

/** The path to a child, the way it is written in JavaScript. */
export function childPath(parent: string, key: string | number): string {
  if (typeof key === 'number') return `${parent}[${key}]`;
  if (/^[\p{ID_Start}_$][\p{ID_Continue}$]*$/u.test(key) && nameOf(key) === key) return parent ? `${parent}.${key}` : key;
  return `${parent}[${written(key)}]`;
}
