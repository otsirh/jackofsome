import { FROM_RIGHT, pieces } from '@jackofsome/kit';
import type { ReactElement, ReactNode } from 'react';
import { codesOf, ESCAPES, HIDDEN_IN_VALUE } from './names.ts';

/** Puts a part of the text on the page. `start` is where in the text it begins. */
type Draw = (part: string, start: number) => ReactNode;

/** A text in quotes, up to its end or the end of all, or words without quotes: a path has some, and so has a broken text. */
const TEXTS = /"[^"\\]*(?:\\.[^"\\]*)*"?|[\p{ID_Continue}$]+(?: +[\p{ID_Continue}$]+)*/gsu;
/** Letters that are read from the right, and the marks that turn around whatever comes after them. */
export const TURNS = new RegExp(String.raw`${FROM_RIGHT.source}|[\u202a-\u202e]`, 'u');

/**
 * JSON, or a path in it, for the page: read from the left, but every text in it in the direction of its own letters. All in one,
 * the signs and numbers beside an Arabic word would go over to its other side, and -12.5 would read "12.5-".
 *
 * These are elements and not the marks that Unicode has for it, so that whatever is selected and copied is only the text.
 */
export function inOrder(text: string, draw: Draw = pieces): ReactNode {
  if (!TURNS.test(text)) return draw(text, 0);
  return apart(text, 0, TEXTS, draw, (part, start) => TURNS.test(part) && (
    // Within such a text the escapes are read from the left, or `\n` would look like `n\`.
    <bdi key={start}>{apart(part, start, ESCAPES, draw, (escapes, start) => <bdi key={start} dir="ltr">{draw(escapes, start)}</bdi>)}</bdi>
  ));
}

/** Of so many characters in a row that nobody can see the codes are shown. Some people hide a whole letter in them. */
const MOST_CODES = 10;

/**
 * A text out of the JSON, as people read it, and beside everything in it that nobody can see its code. The stylesheet draws
 * the codes, so that here too whatever is selected and copied is only the text.
 */
export function withCodes(text: string): ReactNode {
  if (text.search(HIDDEN_IN_VALUE) === -1) return pieces(text);
  return apart(text, 0, HIDDEN_IN_VALUE, pieces, (part, start) => (
    <span key={start} data-code={codesOf(part.slice(0, MOST_CODES)) + (part.length > MOST_CODES ? '…' : '')}>{part}</span>
  ));
}

/** The text with an element for each part that `pattern` finds, unless `element` has none for it. */
function apart(text: string, start: number, pattern: RegExp, draw: Draw, element: (part: string, start: number) => ReactElement | false): ReactNode[] {
  const found: ReactNode[] = [];
  let end = 0;
  for (const { 0: part, index } of text.matchAll(pattern)) {
    const one = element(part, start + index);
    if (!one) continue;
    found.push(draw(text.slice(end, index), start + end), one);
    end = index + part.length;
  }
  found.push(draw(text.slice(end), start + end));
  return bundled(found);
}

/** So many texts and elements lie side by side at most. */
const BUNDLE = 64;

/**
 * A long text can have ten thousand of them. React and Firefox take a time that grows with the square of how many are in one
 * element, which came to ten seconds for a large file on its way to paper. So a long list is made into a tree.
 */
function bundled(parts: ReactNode[]): ReactNode[] {
  if (parts.length <= BUNDLE) return parts;
  return bundled(Array.from({ length: Math.ceil(parts.length / BUNDLE) }, (_, at) => <span key={at}>{parts.slice(at * BUNDLE, (at + 1) * BUNDLE)}</span>));
}
