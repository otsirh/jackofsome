import type { ReactNode } from 'react';

/** Where a row can end: after a space, before the bracket of the next item, or between two Chinese characters. */
const PLACE = /[\n ](?=[\p{L}\p{N}\p{P}])|,(?=[[{])|\p{Ideographic}(?=\p{Ideographic})/gu;

/**
 * A text in pieces for the page. All in one, a long line can take a browser a time that grows with the square of its length:
 * a megabyte in Bulgarian and English holds Chromium for ten seconds and Safari for half a minute.
 *
 * A piece has five thousand characters and goes on to the next place where a row can end in any case, because the mark between
 * two pieces lets one end there. Without the mark Chromium takes them together again.
 */
export function pieces(text: string): ReactNode[] {
  const found: ReactNode[] = [];
  for (let start = 0; start < text.length;) {
    if (start > 0) found.push(<wbr key={start} />);
    PLACE.lastIndex = start + 5_000;
    const end = PLACE.test(text) ? PLACE.lastIndex : text.length;
    found.push(text.slice(start, end));
    start = end;
  }
  return found;
}
