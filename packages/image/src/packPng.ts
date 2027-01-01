import { ownWorker } from './ownWorker.ts';
import { framePng, type Packed } from './png.ts';
import type { Size } from './scale.ts';

/** The picture that is to be packed, then the rows of it that were asked for, or nothing if nobody wants it any more. */
interface Order {
  size?: Size;
  /** How many bytes it may take. */
  most?: number;
  pixels?: ArrayBuffer;
}
/** Which rows are to come next, and at the end all of them packed, or about how many bytes they would take. Nothing if it cannot be done. */
interface Answer {
  wants?: { top: number; rows: number };
  packed?: Packed;
  tooHeavy?: number;
}

// A picture without any rows shows whether there is a worker, and whether the browser packs anything.
const packer = /* @__PURE__ */ ownWorker<Answer>(packHere, async (tell) => Boolean((await tell({ size: { width: 0, height: 0 }, most: 0 } satisfies Order))?.packed));

/**
 * A picture as a PNG, and as light as it gets without taking long. `read` gives so many `rows` of it from `top` on, with four
 * numbers for each pixel. Null if they cannot be read, or if there is no worker that packs them.
 *
 * What would take more than `most` bytes may be left unfinished. Then there is no more of it than about its `size`.
 */
export async function packPng(
  { width, height }: Size, read: (top: number, rows: number) => Uint8ClampedArray<ArrayBuffer>, most: number, signal?: AbortSignal,
): Promise<Blob | { size: number } | null> {
  const tell = await packer();
  if (!tell) return null;
  let answer = await tell({ size: { width, height }, most } satisfies Order);
  try {
    while (answer?.wants) {
      signal?.throwIfAborted();
      const { buffer: pixels } = read(answer.wants.top, answer.wants.rows);
      answer = await tell({ pixels } satisfies Order, [pixels]);
    }
  } catch {
    // The worker still waits for the rest, and holds what it has until then.
    await tell({});
    signal?.throwIfAborted();
    return null;
  }
  if (answer?.tooHeavy) return { size: answer.tooHeavy };
  return answer?.packed ? framePng({ width, height }, answer.packed) : null;
}

/** Runs in the worker. */
function packHere(): void {
  /** So many pixels come at a time. All at once would take as much memory again as the picture itself, and a phone may not have it. */
  const AT_ONCE = 2 ** 20;
  /** A PNG has no room for a longer list of its colors. */
  const MOST_COLORS = 256;
  /** So many bytes are packed so soon that there is nothing to be gained by leaving them unfinished. */
  const SOON = 2 ** 20;

  type Read = (top: number, rows: number) => Promise<Int32Array>;
  /** What each picture does with the rows that come. */
  const waiting = new Map<number, (pixels?: ArrayBuffer) => void>();

  self.onmessage = async ({ data: { id, size, most, pixels } }: MessageEvent<Order & { id: number }>) => {
    if (!size) return waiting.get(id)?.(pixels);
    const say = (answer: Answer, transfer?: ArrayBuffer[]) => self.postMessage({ id, ...answer }, { transfer });
    /** The rows that came last. By the time the next ones are asked for, nobody needs them. */
    let last: ArrayBuffer & { transfer?: (size: number) => void } | undefined;
    const read: Read = (top, rows) => new Promise((resolve, reject) => {
      // This gives their memory back at once. A browser may take its time, until all of the picture is there twice. An older one cannot be told.
      last?.transfer?.(0);
      waiting.set(id, (pixels) => (pixels ? resolve(new Int32Array((last = pixels))) : reject(new Error('Nobody wants it any more'))));
      say({ wants: { top, rows } });
    });
    const answer = await pack(size, most!, read).catch((): Answer => ({}));
    waiting.delete(id);
    say(answer, answer.packed?.rows.map(({ buffer }) => buffer));
  };

  async function pack({ width, height }: Size, most: number, read: Read): Promise<Answer> {
    const atOnce = Math.ceil(AT_ONCE / width);
    // In front of its pixels a PNG says what they are made of. So they are looked at first, as long as there is something to find out.
    const found = { colors: new Map<number, number>(), isSolid: true, isGray: true };
    for (let top = 0; top < height && (found.isSolid || found.isGray || found.colors.size <= MOST_COLORS); top += atOnce) {
      look(await read(top, Math.min(atOnce, height - top)), found);
    }
    const { colors, isSolid, isGray } = found;
    const isListed = colors.size <= MOST_COLORS;
    // First whatever can be seen through, because the file has to say how solid that is. Grays go from dark to light, so what
    // is nearly the same has nearly the same place, and a photo in gray packs as well as without a list.
    const list = isListed ? [...colors.keys()].sort((one, other) => (one >>> 0) - (other >>> 0)) : [];
    list.forEach((color, place) => colors.set(color, place));
    const bits = isListed ? [1, 2, 4, 8].find((bits) => list.length <= 2 ** bits)! : 8;
    const numbers = isListed ? 1 : (isGray ? 1 : 3) + (isSolid ? 0 : 1);
    const length = Math.ceil((width * numbers * bits) / 8);

    // Small letters on an even ground get lighter as they are, and a photo if only the distance of each byte from a guess is
    // stored. Which it is shows at the end, unless one of the two is far behind before that.
    let ways = { asItIs: packing(), guessed: packing() } as { asItIs?: Packing; guessed: Packing };
    const lightest = async () => (await Promise.all(Object.values(ways).map((way) => way.end()))).sort((one, other) => one.size - other.size)[0]!;
    /** How heavy it was when it became too heavy. From there on four rows of every 32 are packed, and stand for the others. */
    let tooHeavy = 0;
    const after = { rows: 0, packed: 0 };
    // The rows are made in the same place every time, for the same reason that the pixels are given back. The last one of a part
    // is still there when the first one of the next part is compared with it: no canvas is so wide that there is only one.
    const [plain, distances] = [1, 2].map(() => new Uint8Array(Math.min(atOnce, height) * (1 + length))) as [Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>];
    let above = new Uint8Array(length);
    for (let top = 0; top < height; top += atOnce) {
      const rows = Math.min(atOnce, height - top);
      const pixels = await read(top, rows);
      let to = 0;
      for (let row = 0; row < rows; row++) {
        if (tooHeavy && row % 32 > 3) continue;
        // In front of each row a byte says how it is stored.
        const line = plain.subarray(to + 1, to + 1 + length);
        const inRow = pixels.subarray(row * width, (row + 1) * width);
        if (isListed) number(inRow, colors, bits, line);
        else split(inRow, isGray, isSolid, line);
        guess(line, above, numbers, distances.subarray(to, to + 1 + length));
        above = line;
        to += 1 + length;
      }
      await Promise.all([ways.asItIs?.write(plain.subarray(0, to)), ways.guessed.write(distances.subarray(0, to))]);
      const { asItIs, guessed } = ways;
      if (asItIs && asItIs.size > 1.1 * guessed.size + 2 ** 16) ways = { guessed };
      if (tooHeavy) {
        after.rows += rows;
        after.packed += to / (1 + length);
      } else if (top + rows < height && Math.min(guessed.size, asItIs?.size ?? Infinity) > Math.max(most, SOON)) {
        // Ended, because until then some of it is held back, and begun anew, to see what the other rows take.
        tooHeavy = (await lightest()).size;
        ways = { asItIs: packing(), guessed: packing() };
      }
    }
    const { size, parts } = await lightest();
    if (tooHeavy) return { tooHeavy: Math.round(tooHeavy + (size * after.rows) / after.packed) };
    return {
      packed: {
        bits,
        kind: isListed ? 3 : (isGray ? 0 : 2) + (isSolid ? 0 : 4),
        list: Uint8Array.from(list.flatMap((color) => [color, color >> 8, color >> 16])),
        solid: Uint8Array.from(list.map((color) => color >>> 24).filter((solid) => solid < 255)),
        rows: parts,
      },
    };
  }

  /** What these pixels are made of: their colors, up to one more than a list has room for, and whether all are solid, or gray. */
  function look(pixels: Int32Array, found: { colors: Map<number, number>; isSolid: boolean; isGray: boolean }): void {
    let last: number | undefined;
    for (let at = 0; at < pixels.length; at++) {
      const pixel = pixels[at]!;
      if (pixel === last) continue;
      last = pixel;
      // From the lowest byte to the highest: red, green, blue and how solid it is.
      if (pixel >>> 24 !== 255) found.isSolid = false;
      if (((pixel ^ (pixel >> 8)) & 0xffff) !== 0) found.isGray = false;
      if (found.colors.size <= MOST_COLORS) found.colors.set(pixel, 0);
    }
  }

  /** For each pixel the place of its color in the list, in so many bits. */
  function number(pixels: Int32Array, colors: Map<number, number>, bits: number, line: Uint8Array): void {
    let last: number | undefined;
    let place: number | undefined;
    line.fill(0);
    for (let x = 0; x < pixels.length; x++) {
      const pixel = pixels[x]!;
      if (pixel !== last) {
        last = pixel;
        place = colors.get(pixel);
        if (place === undefined) throw new Error('The picture has changed since it was looked at');
      }
      line[(x * bits) >> 3]! |= place! << (8 - bits - ((x * bits) & 7));
    }
  }

  /** As many numbers for each pixel as it needs. */
  function split(pixels: Int32Array, isGray: boolean, isSolid: boolean, line: Uint8Array): void {
    for (let x = 0, to = 0; x < pixels.length; x++) {
      const pixel = pixels[x]!;
      line[to++] = pixel;
      if (!isGray) {
        line[to++] = pixel >> 8;
        line[to++] = pixel >> 16;
      }
      if (!isSolid) line[to++] = pixel >> 24;
    }
  }

  let ways: Int8Array<ArrayBuffer>[] = [];
  /**
   * Of each byte the distance from a guess, which goes by the bytes to the left of it and above it. There are five ways to
   * guess (PNG, 9.2), and each row takes the one that leaves the smallest distances, above zero or below (12.8).
   */
  function guess(line: Uint8Array, above: Uint8Array, step: number, into: Uint8Array): void {
    const { length } = line;
    if (ways[0]?.length !== length) ways = [0, 1, 2, 3, 4].map(() => new Int8Array(length));
    const [none, byLeft, byAbove, byBoth, byNearest] = ways as [Int8Array, Int8Array, Int8Array, Int8Array, Int8Array];
    // Each in a variable of its own: in a list they take three times as long.
    let [sum0, sum1, sum2, sum3, sum4] = [0, 0, 0, 0, 0];
    for (let at = 0; at < length; at++) {
      const value = line[at]!;
      const up = above[at]!;
      const left = at < step ? 0 : line[at - step]!;
      const corner = at < step ? 0 : above[at - step]!;
      const a = Math.abs(up - corner);
      const b = Math.abs(left - corner);
      const c = Math.abs(left + up - 2 * corner);
      none[at] = value;
      byLeft[at] = value - left;
      byAbove[at] = value - up;
      byBoth[at] = value - ((left + up) >> 1);
      byNearest[at] = value - (a <= b && a <= c ? left : b <= c ? up : corner);
      sum0 += Math.abs(none[at]!);
      sum1 += Math.abs(byLeft[at]!);
      sum2 += Math.abs(byAbove[at]!);
      sum3 += Math.abs(byBoth[at]!);
      sum4 += Math.abs(byNearest[at]!);
    }
    const sums = [sum0, sum1, sum2, sum3, sum4];
    const way = sums.indexOf(Math.min(...sums));
    into[0] = way;
    into.set(new Uint8Array(ways[way]!.buffer), 1);
  }

  type Packing = ReturnType<typeof packing>;
  /** Packs what is written to it. */
  function packing() {
    const { readable, writable } = new CompressionStream('deflate');
    const writer = writable.getWriter();
    const way = {
      parts: [] as Uint8Array<ArrayBuffer>[],
      size: 0,
      write: (bytes: Uint8Array<ArrayBuffer>) => writer.write(bytes),
      async end() {
        await Promise.all([writer.close(), reading]);
        return way;
      },
    };
    const reading = (async () => {
      const reader = readable.getReader();
      for (let next = await reader.read(); !next.done; next = await reader.read()) {
        way.parts.push(next.value);
        way.size += next.value.length;
      }
    })();
    return way;
  }
}
