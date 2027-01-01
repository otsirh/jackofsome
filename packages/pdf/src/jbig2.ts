/**
 * How likely the less likely of two dots is, in steps, and how that changes: what it gets of the room that there is, which
 * step comes next after the likely dot, and which one after the other (ITU-T T.88, table E.1).
 */
const STEPS = [
  [0x5601, 1, 1], [0x3401, 2, 6], [0x1801, 3, 9], [0x0ac1, 4, 12], [0x0521, 5, 29], [0x0221, 38, 33], [0x5601, 7, 6], [0x5401, 8, 14],
  [0x4801, 9, 14], [0x3801, 10, 14], [0x3001, 11, 17], [0x2401, 12, 18], [0x1c01, 13, 20], [0x1601, 29, 21], [0x5601, 15, 14], [0x5401, 16, 14],
  [0x5101, 17, 15], [0x4801, 18, 16], [0x3801, 19, 17], [0x3401, 20, 18], [0x3001, 21, 19], [0x2801, 22, 19], [0x2401, 23, 20], [0x2201, 24, 21],
  [0x1c01, 25, 22], [0x1801, 26, 23], [0x1601, 27, 24], [0x1401, 28, 25], [0x1201, 29, 26], [0x1101, 30, 27], [0x0ac1, 31, 28], [0x09c1, 32, 29],
  [0x08a1, 33, 30], [0x0521, 34, 31], [0x0441, 35, 32], [0x02a1, 36, 33], [0x0221, 37, 34], [0x0141, 38, 35], [0x0111, 39, 36], [0x0085, 40, 37],
  [0x0049, 41, 38], [0x0025, 42, 39], [0x0015, 43, 40], [0x0009, 44, 41], [0x0005, 45, 42], [0x0001, 45, 43],
] as const;
const [ROOM, MORE, LESS] = [0, 1, 2].map((column) => Uint16Array.from(STEPS, (step) => step[column]!)) as [Uint16Array, Uint16Array, Uint16Array];
/** Nobody can say which of the two is more likely. If it is not the one that was, it is the other one from now on. */
const EVEN = 0x5601;
/** What is too large for the byte that comes next. */
const CARRY = 0x8000000;

/** Puts all dots together into one number, where each takes up less room the more likely it was (T.88, annex E). */
class Coder {
  private readonly bytes = [0];
  /** The number so far, without what went into the bytes, and how far it can still go up. */
  private low = 0;
  private range = 0x8000;
  /** So many times both can be doubled until there is a byte more. */
  private left = 12;
  /** Which of the two is likely, and in what step, after the same dots around it. */
  private readonly likely = new Uint8Array(1 << 16);
  private readonly steps = new Uint8Array(1 << 16);

  /** `around` stands for the dots around this one. */
  dot(around: number, dot: number): void {
    const step = this.steps[around]!;
    const room = ROOM[step]!;
    this.range -= room;
    const isLikely = dot === this.likely[around];
    if (isLikely && this.range >= 0x8000) {
      this.low += room;
      return;
    }
    // The larger part is for the one that is likely.
    if (isLikely === this.range < room) this.range = room;
    else this.low += room;
    if (!isLikely && room === EVEN) this.likely[around] = dot;
    this.steps[around] = (isLikely ? MORE : LESS)[step]!;
    while (this.range < 0x8000) {
      this.range <<= 1;
      this.low <<= 1;
      if (--this.left === 0) this.byte();
    }
  }

  private byte(): void {
    const { bytes } = this;
    if (bytes.at(-1) !== 0xff && this.low >= CARRY) {
      bytes[bytes.length - 1]!++;
      this.low -= CARRY;
    }
    // The byte after 0xff is one bit shorter. What is carried over later has its place there.
    const rest = bytes.at(-1) === 0xff ? 20 : 19;
    bytes.push(this.low >> rest);
    this.low &= (1 << rest) - 1;
    this.left = 27 - rest;
  }

  end(): number[] {
    // Of all the numbers that would do, the one that ends in the most ones. A reader takes what is missing for ones.
    const end = this.low + this.range;
    this.low |= 0xffff;
    if (this.low >= end) this.low -= 0x8000;
    for (let last = 0; last < 2; last++) {
      this.low <<= this.left;
      this.byte();
    }
    if (this.bytes.at(-1) !== 0xff) this.bytes.push(0xff);
    return [...this.bytes.slice(1), 0xac];
  }
}

/**
 * How likely a dot is goes by sixteen that come before it. Of four of them a picture says itself where they are: so far to
 * the right, and so far down. These are the places that all programs choose (T.88, 6.2.5.4).
 */
const AROUND = [3, -1, -3, -1, 2, -2, -2, -2];
/** Before each row it is said whether it is the same as the one above it, as if that were a dot with these around it. */
const SAME_ROW = 0x9b25;
/** With all of the sixteen, and a row that is the same is left out. */
const HOW = 8;

/**
 * A picture in two colours, without any loss, as `/JBIG2Decode` reads it. `dots` are packed as in a PDF: eight in a byte,
 * each row in bytes of its own, and 1 is white. A page of letters takes little more than half the room of a fax.
 */
export function jbig2(dots: Uint8Array, width: number, height: number): Uint8Array<ArrayBuffer> {
  const coder = new Coder();
  const inRow = Math.ceil(width / 8);
  // Here a dot is a number of its own, and 1 is black. Beside the picture and above it everything is white.
  let [further, above, row] = Array.from({ length: 3 }, () => new Uint8Array(width + 4)) as [Uint8Array, Uint8Array, Uint8Array];
  let wasSame = false;
  for (let y = 0; y < height; y++) {
    let isSame = true;
    for (let x = 0; x < width; x++) {
      const dot = ((dots[y * inRow + (x >> 3)]! >> (7 - (x & 7))) & 1) ^ 1;
      row[x] = dot;
      if (dot !== above[x]) isSame = false;
    }
    coder.dot(SAME_ROW, Number(isSame !== wasSame));
    wasSame = isSame;
    if (!isSame) {
      // Five dots of the row before the last one, seven of the last one, and the four before this one.
      let [one, two, three] = [further[0]! * 2 + further[1]!, above[0]! * 4 + above[1]! * 2 + above[2]!, 0];
      for (let x = 0; x < width; x++) {
        one = ((one << 1) | further[x + 2]!) & 0x1f;
        two = ((two << 1) | above[x + 3]!) & 0x7f;
        coder.dot((one << 11) | (two << 4) | three, row[x]!);
        three = ((three << 1) | row[x]!) & 0xf;
      }
    }
    [further, above, row] = [above, row, further];
  }
  // The page, with two numbers for its resolution, and the only thing on it, with two for its place. Nobody has to know any of these.
  const size = [...u32(width), ...u32(height), ...u32(0), ...u32(0)];
  return Uint8Array.from([...part(0, 48, [...size, 0, 0, 0]), ...part(1, 38, [...size, 0, HOW, ...AROUND, ...coder.end()])]);
}

/** A part of a picture, and of what kind it is (T.88, 7.3). None is made of others, and all are on page 1. */
const part = (number: number, kind: number, body: number[]): number[] => [...u32(number), kind, 0, 1, ...u32(body.length), ...body];

const u32 = (value: number): number[] => [value >>> 24, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
