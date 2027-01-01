import bidiFactory from 'bidi-js';

/** Which way each character of a line is read, by the Unicode bidi algorithm. */
export const bidi = bidiFactory();

/** Whether a line is read from the right, which its first letter says. */
export const isFromRight = (line: string): boolean => bidi.getEmbeddingLevels(line).paragraphs[0]?.level === 1;

/** The pieces of a line in the order they are seen, from left to right: rule L2 of that algorithm. */
export function asSeen<Piece extends { level: number }>(pieces: Piece[]): Piece[] {
  const seen = [...pieces];
  for (let level = pieces.reduce((most, piece) => Math.max(most, piece.level), 0); level > 0; level--) {
    for (let start = 0; start < seen.length; start++) {
      let end = start;
      while (end < seen.length && seen[end]!.level >= level) end++;
      for (let [from, to] = [start, end - 1]; from < to; from++, to--) [seen[from], seen[to]] = [seen[to]!, seen[from]!];
      start = end;
    }
  }
  return seen;
}
