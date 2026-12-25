/**
 * Writes grey pictures, and pictures in the inks of a press, as JPEGs. A browser only writes those in red, green and
 * blue, and any other picture saved like that would no longer match the colour space its PDF names for it.
 *
 * Baseline JPEG with the tables the standard itself suggests (Annex K): the picture is cut
 * into blocks of 8 by 8, each block is turned into 64 frequencies, the fine ones are stored
 * coarsely, and what is left is written with short codes for what comes up often.
 */

/** How coarsely each frequency is stored at quality 50, row by row from the coarsest: first for light and dark, then for colour, where the eye sees less. */
const COARSENESS = [
  [
    16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
  ],
  [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, ...Array<number>(38).fill(99)],
];
/**
 * What is stored of a pixel in cyan, magenta, yellow and black: how bright the first three are together, how blue and how
 * red, and the black as it is. Each is a sum: so many times each ink, and a last number that puts the middle at zero.
 * Adobe's own programs store inks like this. It takes a third less room than the inks themselves.
 */
const MIXTURES = [
  [-0.299, -0.587, -0.114, 0, 127],
  [0.168736, 0.331264, -0.5, 0, 0],
  [-0.5, 0.418688, 0.081312, 0, 0],
  [0, 0, 0, 1, -128],
] as const;
/** Which of the two ways of coarseness each of them gets. */
const TABLE_OF = [0, 1, 1, 0] as const;
/** The note by which readers know that inks are stored as above, by the 2 at its end. */
const ADOBE = [...'Adobe'].map((char) => char.charCodeAt(0)).concat(0, 100, 0, 0, 0, 0, 2);

/** The order in which the frequencies of a block are written: in a zigzag from the coarsest to the finest. */
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

/** The standard codes: how many there are of each length from 1 to 16 bits, then what each stands for, shortest first. */
const FIRST_COUNTS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const FIRST_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const REST_COUNTS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125];
const REST_VALUES = (
  '01020300041105122131410613516107227114328191a1082342b1c11552d1f0' + '2433627282090a161718191a25262728292a3435363738393a43444546474849' +
  '4a535455565758595a636465666768696a737475767778797a83848586878889' + '8a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5' +
  'c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa'
).match(/../g)!.map((byte) => parseInt(byte, 16));

interface Codes {
  code: number[];
  length: number[];
}

function codes(counts: number[], values: number[]): Codes {
  const table: Codes = { code: [], length: [] };
  let code = 0;
  let at = 0;
  counts.forEach((count, index) => {
    for (let number = 0; number < count; number++, at++) {
      table.code[values[at]!] = code++;
      table.length[values[at]!] = index + 1;
    }
    code <<= 1;
  });
  return table;
}

const FIRST = codes(FIRST_COUNTS, FIRST_VALUES);
const REST = codes(REST_COUNTS, REST_VALUES);

/** What the quick way of finding the frequencies leaves each row and column multiplied by. */
const SCALES = [1, 1.387039845, 1.306562965, 1.175875602, 1, 0.785694958, 0.5411961, 0.275899379];

/**
 * The frequencies of eight values, in place, `step` apart (the quick method of Arai, Agui and
 * Nakajima, as in libjpeg's jfdctflt.c). The results come out scaled, which `SCALES` undoes.
 */
function frequencies(block: Float64Array, from: number, step: number): void {
  // One by one, and not as a list: a page goes through here millions of times.
  const a = from;
  const b = a + step;
  const c = b + step;
  const d = c + step;
  const e = d + step;
  const f = e + step;
  const g = f + step;
  const h = g + step;
  const sum07 = block[a]! + block[h]!;
  const difference07 = block[a]! - block[h]!;
  const sum16 = block[b]! + block[g]!;
  const difference16 = block[b]! - block[g]!;
  const sum25 = block[c]! + block[f]!;
  const difference25 = block[c]! - block[f]!;
  const sum34 = block[d]! + block[e]!;
  const difference34 = block[d]! - block[e]!;

  const outer = sum07 + sum34;
  const outerDifference = sum07 - sum34;
  const inner = sum16 + sum25;
  const innerDifference = sum16 - sum25;
  block[a] = outer + inner;
  block[e] = outer - inner;
  const even = (innerDifference + outerDifference) * 0.707106781;
  block[c] = outerDifference + even;
  block[g] = outerDifference - even;

  const low = difference34 + difference25;
  const middle = difference25 + difference16;
  const high = difference16 + difference07;
  const shared = (low - high) * 0.382683433;
  const lower = 0.5411961 * low + shared;
  const upper = 1.306562965 * high + shared;
  const centre = middle * 0.707106781;
  const plus = difference07 + centre;
  const minus = difference07 - centre;
  block[f] = minus + lower;
  block[d] = minus - lower;
  block[b] = plus + upper;
  block[h] = plus - upper;
}

/** Collects bits into bytes. After a byte of all ones a zero follows, so that it is not read as a marker. */
class Bits {
  bytes = new Uint8Array(1 << 16);
  length = 0;
  private held = 0;
  private count = 0;

  byte(value: number): void {
    if (this.length === this.bytes.length) {
      const larger = new Uint8Array(this.bytes.length * 2);
      larger.set(this.bytes);
      this.bytes = larger;
    }
    this.bytes[this.length++] = value;
  }

  write(value: number, length: number): void {
    this.held = (this.held << length) | value;
    this.count += length;
    while (this.count >= 8) {
      this.count -= 8;
      const byte = (this.held >>> this.count) & 0xff;
      this.byte(byte);
      if (byte === 0xff) this.byte(0);
    }
    this.held &= (1 << this.count) - 1;
  }

  /** Fills the last byte with ones, as the standard asks. */
  finish(): void {
    if (this.count > 0) this.write((1 << (8 - this.count)) - 1, 8 - this.count);
  }
}

/**
 * A JPEG of grey samples or of inks, a byte each, row by row: one or four `components` a pixel.
 * `quality` runs from 0 to 1 and means what it does to libjpeg, and so to the browsers built on it.
 */
export function encodeJpeg(samples: Uint8Array, width: number, height: number, components: 1 | 4, quality: number): Uint8Array {
  const percent = Math.min(100, Math.max(1, Math.round(quality * 100)));
  const scale = percent < 50 ? 5000 / percent : 200 - 2 * percent;
  const coarseness = COARSENESS.slice(0, components === 1 ? 1 : 2).map((table) => table.map((value) => Math.min(255, Math.max(1, Math.floor((value * scale + 50) / 100)))));
  const divisors = coarseness.map((table) => table.map((value, index) => 1 / (value * SCALES[index >> 3]! * SCALES[index & 7]! * 8)));

  const out = new Bits();
  const marker = (code: number, content: number[]) => {
    for (const byte of [0xff, code, (content.length + 2) >> 8, (content.length + 2) & 0xff, ...content]) out.byte(byte);
  };
  const parts = Array.from({ length: components }, (_, part) => part);
  out.byte(0xff);
  out.byte(0xd8);
  if (components === 4) marker(0xee, ADOBE);
  marker(0xdb, coarseness.flatMap((table, number) => [number, ...ZIGZAG.map((index) => table[index]!)]));
  marker(0xc0, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, components, ...parts.flatMap((part) => [part + 1, 0x11, TABLE_OF[part]!])]);
  marker(0xc4, [0x00, ...FIRST_COUNTS, ...FIRST_VALUES]);
  marker(0xc4, [0x10, ...REST_COUNTS, ...REST_VALUES]);
  marker(0xda, [components, ...parts.flatMap((part) => [part + 1, 0x00]), 0, 63, 0]);

  const block = new Float64Array(64);
  const levels = new Int32Array(64);
  const previous = new Int32Array(components);
  for (let top = 0; top < height; top += 8) {
    for (let left = 0; left < width; left += 8) {
      for (const part of parts) {
        const mixture = MIXTURES[part]!;
        const divisor = divisors[TABLE_OF[part]!]!;
        // Past the right and bottom edges the last pixel is repeated.
        for (let y = 0; y < 8; y++) {
          const row = Math.min(top + y, height - 1) * width;
          for (let x = 0; x < 8; x++) {
            const at = (row + Math.min(left + x, width - 1)) * components;
            block[y * 8 + x] = components === 1
              ? samples[at]! - 128
              : mixture[0] * samples[at]! + mixture[1] * samples[at + 1]! + mixture[2] * samples[at + 2]! + mixture[3] * samples[at + 3]! + mixture[4];
          }
        }
        for (let row = 0; row < 8; row++) frequencies(block, row * 8, 1);
        for (let column = 0; column < 8; column++) frequencies(block, column, 8);
        for (let index = 0; index < 64; index++) levels[index] = Math.round(block[ZIGZAG[index]!]! * divisor[ZIGZAG[index]!]!);

        // The first frequency is the block's average, written as its difference from the block before.
        writeNumber(out, FIRST, 0, levels[0]! - previous[part]!);
        previous[part] = levels[0]!;
        let zeros = 0;
        for (let index = 1; index < 64; index++) {
          if (levels[index] === 0) {
            zeros++;
            continue;
          }
          for (; zeros > 15; zeros -= 16) out.write(REST.code[0xf0]!, REST.length[0xf0]!);
          writeNumber(out, REST, zeros << 4, levels[index]!);
          zeros = 0;
        }
        if (zeros > 0) out.write(REST.code[0]!, REST.length[0]!);
      }
    }
  }
  out.finish();
  out.byte(0xff);
  out.byte(0xd9);
  return out.bytes.slice(0, out.length);
}

/** A number is written as the code for how many bits it takes, then those bits. */
function writeNumber(out: Bits, table: Codes, prefix: number, value: number): void {
  const length = 32 - Math.clz32(Math.abs(value));
  out.write(table.code[prefix | length]!, table.length[prefix | length]!);
  if (length > 0) out.write(value < 0 ? value + (1 << length) - 1 : value, length);
}
