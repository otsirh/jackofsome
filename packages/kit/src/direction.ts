/** Hebrew, Arabic and all other scripts that are read from the right, and the invisible marks that can turn a line that way. */
export const FROM_RIGHT = /[\u0590-\u08ff\u200f\u2066-\u2068\ufb1d-\ufdff\ufe70-\ufefc\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
/** Any letter, and the mark that stands for one that is read from the left. */
const LETTER = /[\p{L}\u200e]/u;

/**
 * Whether the text in a box has to wrap, so that all of it can be read. The box has the direction of the page, and each line
 * its own. Chromium and Firefox scroll only to the side where a line ends that is read like the page, so nobody would see
 * the end of a long one that is read the other way.
 *
 * The others do not wrap, because in a line of a megabyte that does, Chromium takes seconds over every letter typed. And the
 * box does not get the direction of its text instead: that can have lines of both kinds, and when a box turns round, Firefox
 * forgets what can be undone.
 */
export function hasToWrap(text: string, page: 'ltr' | 'rtl'): boolean {
  // The hint in an empty box is a sentence, and in some languages it is longer than the box is wide.
  if (text === '') return true;
  // On a page in Arabic nearly every text has a line that is read the other way: a number is enough.
  if (page === 'rtl') return true;
  // This is asked at every letter typed. Most texts have nothing from the right, and splitting a big one takes long.
  return FROM_RIGHT.test(text) && text.split('\n').some(isFromRight);
}

/**
 * The browser goes by the first letter of a line. Here whatever is from those scripts counts as one: a text that wraps for
 * no need does no harm, and a line that is missed cannot be read to its end.
 */
function isFromRight(line: string): boolean {
  const at = line.search(FROM_RIGHT);
  return at !== -1 && !LETTER.test(line.slice(0, at));
}
