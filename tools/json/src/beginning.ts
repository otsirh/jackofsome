import { characters } from './parse.ts';

/** How far back from the end a good place to cut is looked for. No letter is as long as that. */
const NEAR = 1000;

/**
 * No more than the first `length` characters of a text. They end with a line if they can, else after a space or a comma, so
 * that no number and no word is taken for a whole one, else between two letters.
 */
export function beginning(text: string, length: number): string {
  if (text.length <= length) return text;
  const near = Math.max(0, length - NEAR);
  // Without the first half of an emoji at the end, which would count as a letter.
  const letters = characters(text.slice(near, length).replace(/[\ud800-\udbff]$/, ''));
  // The last one may go on after the end.
  letters.pop();
  const whole = letters.lastIndexOf('\n') + 1
    || letters.findLastIndex((letter) => letter === ' ' || letter === ',') + 1
    || letters.length;
  return text.slice(0, near) + letters.slice(0, whole).join('');
}
