import bidiFactory from 'bidi-js';

/** Which way each character of a line is read, by the Unicode bidi algorithm. */
export const bidi = bidiFactory();

/** The pieces of a line in the order they are seen, from left to right: rule L2 of that algorithm. */
export function asSeen<Piece extends { level: number }>(pieces: Piece[]): Piece[] {
  const seen = [...pieces];
  for (let level = Math.max(0, ...pieces.map((piece) => piece.level)); level > 0; level--) {
    for (let start = 0; start < seen.length; start++) {
      let end = start;
      while (end < seen.length && seen[end]!.level >= level) end++;
      if (end > start) seen.splice(start, end - start, ...seen.slice(start, end).reverse());
      start = end;
    }
  }
  return seen;
}
