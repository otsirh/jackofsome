/**
 * Up to version 17, Safari goes on in the middle of a whole character when nothing fits it, and takes its second half for one
 * that stands alone: "👍" would fall apart at every key that is typed. There it has to look back for the first half. That
 * takes it several times as long, so no other browser is asked to.
 */
const TAKES_APART = /\p{Cs}/u.test('👍');

/**
 * Half of a character, such as is left of an emoji that was cut through. For a regular expression with the flag `u`.
 *
 * Whatever fits anything else, such as `[^\p{L}]`, fits the second half of a whole character in Safari as well. So it leaves
 * out halves by name, `[^\p{L}\p{Cs}]`, and `orHalf()` is for where they are meant too.
 */
export const HALF = TAKES_APART ? String.raw`\p{Cs}(?<![\u{10000}-\u{10ffff}])` : String.raw`\p{Cs}`;

/** What could stand between brackets, or half of a character. In one pair of brackets where it can be: that is the quickest. */
export const orHalf = (these: string): string => (TAKES_APART ? `(?:[${these}]|${HALF})` : String.raw`[${these}\p{Cs}]`);
