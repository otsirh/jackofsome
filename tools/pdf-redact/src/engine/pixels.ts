/** Whole pixels of a picture: from `left` and `top` up to `right` and `bottom`, without those. */
export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Some browsers change what a page reads back from a canvas by a hair, so that it cannot tell one
 * computer from another by it: Brave and Firefox the last bit or two of a colour here and there,
 * Safari up to three steps at an edge, of how solid a pixel is too. A pixel this near to black and
 * to solid is black, and one whose red, green and blue are this near to each other is gray.
 */
const HAIR = 3;

/**
 * What the browser read back from the canvas is not what was drawn on it. Out of memory, a browser
 * may keep nothing of a drawing without a word. And some hand a page other pixels than its own.
 */
export class ReadBackError extends Error {}

/**
 * Makes sure the boxes came back as black as they were drawn, and leaves them black to the last bit.
 * `data` is the picture as it was read back: red, green, blue and how solid, a row after another.
 */
export function blacken(data: Uint8ClampedArray, width: number, boxes: Area[]): void {
  for (const { left, top, right, bottom } of boxes) {
    for (let y = top; y < bottom; y++) {
      for (let at = (y * width + left) * 4; at < (y * width + right) * 4; at += 4) {
        if (data[at]! > HAIR || data[at + 1]! > HAIR || data[at + 2]! > HAIR || data[at + 3]! < 255 - HAIR) throw new ReadBackError('A box did not come back black');
        // Whatever hair was added on the way back, what is saved under a box is black and nothing else.
        data[at] = data[at + 1] = data[at + 2] = 0;
      }
    }
  }
}

/**
 * The pixels a row after another, deflated: a byte for each in a picture without colour, three
 * otherwise. Nothing, if that is not lighter than `limit` bytes, or where there is nothing to
 * deflate with.
 */
export async function packed(data: Uint8ClampedArray, limit = Infinity): Promise<{ bytes: Uint8Array; gray: boolean } | null> {
  if (typeof CompressionStream === 'undefined') return null;
  let gray = true;
  for (let at = 0; gray && at < data.length; at += 4) {
    gray = Math.max(data[at]!, data[at + 1]!, data[at + 2]!) - Math.min(data[at]!, data[at + 1]!, data[at + 2]!) <= HAIR;
  }
  const each = gray ? 1 : 3;
  const pixels = new Uint8Array((data.length / 4) * each);
  for (let from = 0, to = 0; from < data.length; from += 4, to += each) {
    pixels[to] = data[from]!;
    if (gray) continue;
    pixels[to + 1] = data[from + 1]!;
    pixels[to + 2] = data[from + 2]!;
  }
  const reader = new Blob([pixels]).stream().pipeThrough(new CompressionStream('deflate')).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    parts.push(part.value);
    size += part.value.length;
    // A scan or a photo does not get lighter this way, and packing the rest of it is time for nothing.
    if (size >= limit) {
      // Not waited for: what matters is that no more is asked of it.
      reader.cancel().catch(() => {});
      return null;
    }
  }
  return { bytes: new Uint8Array(await new Blob(parts).arrayBuffer()), gray };
}
