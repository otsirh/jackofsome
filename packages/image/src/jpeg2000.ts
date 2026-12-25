import { onePiece } from './jpeg.ts';

/**
 * What can be told about a JPEG 2000 from its bytes. No browser opens one, but a PDF may have it. It is a row of boxes, each
 * with its size, four letters that say what is in it, and the content. In one of them are the codes of the picture, and a file
 * may also have those alone.
 */

/** The boxes that say how the picture is to be read. Any other one is about it: what it shows, where it was taken, whose it is. */
const NEEDED = ['jP  ', 'ftyp', 'rreq', 'jp2h', 'jpch', 'jplh'];
const PICTURE = 'jp2c';

/** The JPEG 2000 with its picture and nothing else, or null if it cannot be followed to that. The same bytes if there is nothing else. */
export function bareJpeg2000(bytes: Uint8Array): Uint8Array | null {
  if (bytes[0] === 0xff) return bareCodes(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const kept: Uint8Array[] = [];
  let hasPicture = false;
  for (let at = 0, end; at + 8 <= bytes.length; at = end) {
    const size = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    // A size of 1 means that it did not fit there and follows the letters, and 0 that the box goes on up to the end of the file.
    const from = at + (size === 1 ? 16 : 8);
    if (from > bytes.length) return null;
    end = size === 0 ? bytes.length : at + (size === 1 ? Number(view.getBigUint64(at + 8)) : size);
    if (end < from || end > bytes.length) return null;
    if (type === PICTURE) {
      const codes = bareCodes(bytes.subarray(from, end));
      if (!codes) return null;
      if (codes.length === end - from) {
        kept.push(bytes.subarray(at, end));
      } else {
        const head = new Uint8Array(8);
        new DataView(head.buffer).setUint32(0, codes.length + 8);
        head.set(bytes.subarray(at + 4, at + 8), 4);
        kept.push(head, codes);
      }
      hasPicture = true;
    } else if (NEEDED.includes(type)) {
      kept.push(bytes.subarray(at, end));
    }
  }
  return hasPicture ? onePiece(kept, bytes) : null;
}

/** The same for the codes alone: a row of segments as in a JPEG, up to the first part of the picture. One kind of them is a remark. */
function bareCodes(bytes: Uint8Array): Uint8Array | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0x4f) return null;
  const kept = [bytes.subarray(0, 2)];
  let at = 2;
  while (bytes[at] === 0xff && bytes[at + 1] !== 0x90) {
    const to = at + 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!);
    if (bytes[at + 1] !== 0x64) kept.push(bytes.subarray(at, to));
    at = to;
  }
  if (bytes[at] !== 0xff) return null;
  kept.push(bytes.subarray(at));
  return onePiece(kept, bytes);
}
