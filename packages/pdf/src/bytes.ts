/** Every byte as the character with the same number. No decoder does that: the one called Latin-1 is Windows-1252. */
export function asText(bytes: Uint8Array): string {
  let text = '';
  // With `...` they would be taken one by one, which is several times slower, and a picture has millions of them.
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode.apply(null, bytes.subarray(at, at + 8192) as unknown as number[]);
  return text;
}

export function asBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let at = 0; at < text.length; at++) bytes[at] = text.charCodeAt(at);
  return bytes;
}

/** Where in a file this part of it is, the last time if it is there more than once. Less than zero if it is not there. */
export function lastPlaceOf(part: Uint8Array, file: Uint8Array): number {
  let at = file.length;
  do at = at > 0 ? file.lastIndexOf(part[0]!, at - 1) : -1;
  while (at >= 0 && part.some((byte, index) => byte !== file[at + index]));
  return at;
}

/** What a byte is to whoever reads a PDF: 1 for white space, 2 for a mark that ends a word. */
export const KIND = new Uint8Array(256);
for (const byte of [0, 9, 10, 12, 13, 32]) KIND[byte] = 1;
for (const mark of '()<>[]{}/%') KIND[mark.charCodeAt(0)] = 2;

/**
 * Rows of a picture or of numbers pack better if of each byte only the distance from a guess is stored. This is what a
 * byte may be, going by the ones that are known: to the left of it, above it, and above the one to the left (PNG, 9.2).
 */
export function guess(kind: number, left: number, above: number, corner: number): number {
  if (kind === 0) return 0;
  if (kind === 1) return left;
  if (kind === 2) return above;
  if (kind === 3) return (left + above) >> 1;
  // Whichever of the three is the nearest to where they lead, if the rows go on as evenly as that.
  const byLeft = Math.abs(above - corner);
  const byAbove = Math.abs(left - corner);
  const byCorner = Math.abs(left + above - 2 * corner);
  return byLeft <= byAbove && byLeft <= byCorner ? left : byAbove <= byCorner ? above : corner;
}
