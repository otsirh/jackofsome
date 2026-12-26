import { CanvasLimitError, HAIR } from '@jackofsome/image';

/** Pixels of a picture: from `left` and `top` up to `right` and `bottom`, without those. */
export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const isEmpty = ({ left, top, right, bottom }: Area) => left >= right || top >= bottom;

/** What two areas share. */
export const common = (one: Area, other: Area): Area => ({
  left: Math.max(one.left, other.left),
  top: Math.max(one.top, other.top),
  right: Math.min(one.right, other.right),
  bottom: Math.min(one.bottom, other.bottom),
});

/** The same area, but counted from the corner of a part that it is in. */
export const within = ({ left, top, right, bottom }: Area, part: Area): Area => ({ left: left - part.left, top: top - part.top, right: right - part.left, bottom: bottom - part.top });

/** What is left of an area without all that the others cover, in as many pieces as it takes. */
export function uncovered(area: Area, others: Area[]): Area[] {
  return others.reduce((pieces, other) => pieces.flatMap((piece) => {
    const { left, top, right, bottom } = common(piece, other);
    if (isEmpty({ left, top, right, bottom })) return piece;
    const around = [{ ...piece, bottom: top }, { ...piece, top: bottom }, { left: piece.left, top, right: left, bottom }, { left: right, top, right: piece.right, bottom }];
    return around.filter((part) => !isEmpty(part));
  }), [area]);
}

/**
 * Makes sure the boxes came back as black as they were drawn, give or take the hair that some browsers
 * add, and leaves them black to the last bit. Out of memory, a browser may keep nothing of a drawing
 * without a word, and then this throws `CanvasLimitError`.
 * `data` is the picture as it was read back: red, green, blue and how solid, a row after another.
 */
export function blacken(data: Uint8ClampedArray, width: number, boxes: Area[]): void {
  for (const { left, top, right, bottom } of boxes) {
    for (let y = top; y < bottom; y++) {
      for (let at = (y * width + left) * 4; at < (y * width + right) * 4; at += 4) {
        if (data[at]! > HAIR || data[at + 1]! > HAIR || data[at + 2]! > HAIR || data[at + 3]! < 255 - HAIR) throw new CanvasLimitError('A box did not come back black');
        // Whatever hair was added on the way back, what is saved under a box is black and nothing else.
        data[at] = data[at + 1] = data[at + 2] = 0;
      }
    }
  }
}

/** Pixels that would tell something about what is hidden, and the part of the picture that they belong to. */
export interface Lost {
  area: Area;
  seen: Area;
}

/**
 * Gives each lost pixel the colour of the nearest one in its part of the picture that is neither lost nor under a box. So
 * nothing is left of what it had, and nobody sees that there was something. Where all of a part is lost, as the gap between two
 * cells of a table may be, the colour comes from the parts next to it. `data` is as it is for `blacken`.
 */
export function mend(data: Uint8ClampedArray, width: number, lost: Lost[], boxes: Area[]): void {
  const open = lost.flatMap(({ area, seen }) => uncovered(area, boxes).map((piece) => ({ area: piece, seen })));
  /** Where each row of an area begins and ends. */
  const rows = ({ left, top, right, bottom }: Area) => Array.from({ length: bottom - top }, (_, row) => [(top + row) * width + left, (top + row) * width + right] as const);
  const isKnown = new Uint8Array(data.length / 4).fill(1);
  for (const [from, to] of [...open.map(({ area }) => area), ...boxes].flatMap(rows)) isKnown.fill(0, from, to);
  // White, as the paper is, wherever there is nothing to take a colour from.
  for (const [from, to] of open.flatMap(({ area }) => rows(area))) data.fill(255, from * 4, to * 4);

  const spread = (pieces: Lost[]) => {
    // One pixel further in every time, and only from what was known before.
    for (let next: [to: number, from: number][] = []; ; next = []) {
      for (const { area: { left, top, right, bottom }, seen } of pieces) {
        for (let y = top; y < bottom; y++) {
          for (let x = left; x < right; x++) {
            const at = y * width + x;
            if (isKnown[at]) continue;
            if (y + 1 < seen.bottom && isKnown[at + width]) next.push([at, at + width]);
            else if (y > seen.top && isKnown[at - width]) next.push([at, at - width]);
            else if (x + 1 < seen.right && isKnown[at + 1]) next.push([at, at + 1]);
            else if (x > seen.left && isKnown[at - 1]) next.push([at, at - 1]);
          }
        }
      }
      if (next.length === 0) return;
      for (const [to, from] of next) {
        data.copyWithin(to * 4, from * 4, from * 4 + 4);
        isKnown[to] = 1;
      }
    }
  };
  spread(open);

  const rest = open.filter(({ area: { left, top } }) => !isKnown[top * width + left]);
  if (rest.length === 0) return;
  // What lies beside all of the parts may be what is hidden.
  const isSeen = new Uint8Array(isKnown.length);
  for (const [from, to] of lost.flatMap(({ seen }) => rows(seen))) isSeen.set(isKnown.subarray(from, to), from);
  isKnown.set(isSeen);
  spread(rest.map(({ area }) => ({ area, seen: { left: 0, top: 0, right: width, bottom: isKnown.length / width } })));
}

/**
 * The pixels a row after another, deflated: a byte for each in a picture without colour, three
 * otherwise. Nothing, if that is not lighter than `limit` bytes, or where there is nothing to
 * deflate with.
 */
export async function packed(data: Uint8ClampedArray, limit = Infinity): Promise<{ bytes: Uint8Array; gray: boolean } | null> {
  if (typeof CompressionStream === 'undefined') return null;
  // Red, green and blue this near to each other are gray that a browser has added its hair to.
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
