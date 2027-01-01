import { letters } from './sniff.ts';

/** What stands in front of the content of a chunk: four letters of type and four bytes of length. */
const HEAD = 8;
/** Where the content of the only chunk starts in a bare file. */
const CONTENT = 12 + HEAD;
/** With loss a picture is stored in squares of so many pixels a side. */
const SQUARE = 16;
/** An encoder may leave a byte or three at the end that no reader asks for, and never this many. */
const SPARE = 8;

/**
 * The WebP with its picture and nothing else. Null if it moves, or if anything may be seen through it: what color it has
 * where there is nothing to be seen, only a decoder of our own could tell.
 */
export function bareWebp(bytes: Uint8Array): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 12; at + HEAD <= bytes.length;) {
    const type = letters(view, at);
    const end = at + HEAD + view.getUint32(at + 4, true);
    if (end > bytes.length || ['ALPH', 'ANIM', 'ANMF'].includes(type)) return null;
    // Packed without loss, it has a bit behind its two sides that says whether it can be seen through.
    if (type === 'VP8L' && bytes[at + HEAD + 4]! & 0x10) return null;
    if (type === 'VP8L' || type === 'VP8 ') return wrap(bytes.subarray(at, end));
    at = end + (end & 1);
  }
  return null;
}

/** A file with this chunk alone. Its length is filled up to an even one. */
function wrap(chunk: Uint8Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(12 + chunk.length + (chunk.length & 1));
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode('RIFF....WEBP'));
  view.setUint32(4, bytes.length - HEAD, true);
  bytes.set(chunk, 12);
  view.setUint32(16, chunk.length - HEAD, true);
  return bytes;
}

/** A bare file without its last bytes. */
export const cutWebp = (bare: Uint8Array): Uint8Array<ArrayBuffer> => wrap(bare.subarray(12, -SPARE));

/** A bare file that says its sides go on to where its squares end, and so many rows of squares further. Null if it is not stored in squares. */
export function wholeWebp(bare: Uint8Array<ArrayBuffer>, further = 0): Uint8Array<ArrayBuffer> | null {
  const whole = bare.slice();
  const view = new DataView(whole.buffer);
  if (letters(view, 12) === 'VP8L') return null;
  // The sides come after six other bytes, and the two highest bits of each are about something else.
  const squares = (at: number) => Math.ceil((view.getUint16(at, true) & 0x3fff) / SQUARE);
  view.setUint16(CONTENT + 6, squares(CONTENT + 6) * SQUARE, true);
  view.setUint16(CONTENT + 8, (squares(CONTENT + 8) + further) * SQUARE, true);
  return whole;
}
