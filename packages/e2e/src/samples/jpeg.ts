import { joinBytes, latin1, u16 } from './bytes.ts';

/**
 * Writes a JPEG of our own instead of asking the browser for one, so that a sample is the same bytes in every
 * browser. The plainest kind there is: blocks of 8 by 8 pixels, each turned into 64 frequencies, the fine
 * ones stored coarsely, with the tables that the standard suggests (Annex K).
 */

/** The order the frequencies are written in: along the diagonals, from the coarsest to the finest. */
const ZIGZAG = Array.from({ length: 64 }, (_, index) => index).sort((a, b) => {
  const [rowA, rowB] = [a >> 3, b >> 3];
  const diagonal = rowA + (a & 7);
  return diagonal - (rowB + (b & 7)) || (diagonal % 2 ? rowA - rowB : rowB - rowA);
});

/** How coarsely each frequency is stored at quality 50, row by row. */
const COARSENESS = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];

/** The codes: how many there are of each length from 1 to 16 bits, then what each stands for. */
const FIRST = codes([0, 1, 5, 1, 1, 1, 1, 1, 1], '000102030405060708090a0b');
const REST = codes(
  [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125],
  '01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a' +
    '434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aa' +
    'b2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa',
);

interface Codes {
  /** The table as it goes into the file. */
  table: number[];
  code: number[];
  length: number[];
}

function codes(counts: number[], values: string): Codes {
  const meanings = [...Buffer.from(values, 'hex')];
  const lengths = Array.from({ length: 16 }, (_, index) => counts[index] ?? 0);
  const result: Codes = { table: [...lengths, ...meanings], code: [], length: [] };
  let code = 0;
  let at = 0;
  lengths.forEach((count, index) => {
    for (let number = 0; number < count; number++, at++) {
      result.code[meanings[at]!] = code++;
      result.length[meanings[at]!] = index + 1;
    }
    code <<= 1;
  });
  return result;
}

/** What each of eight values adds to each of eight frequencies. */
const WAVES = Array.from({ length: 64 }, (_, index) => {
  const [frequency, at] = [index >> 3, index & 7];
  return (frequency === 0 ? Math.SQRT1_2 : 1) * 0.5 * Math.cos(((2 * at + 1) * frequency * Math.PI) / 16);
});

interface Options {
  quality: number;
  gray: boolean;
  /** What goes in before the picture: the camera's notes, a colour profile. */
  segments: [marker: number, content: Uint8Array][];
}

/** From four bytes for each pixel, the last of which is left out: a JPEG has nothing to see through. */
export function encodeJpeg(pixels: Uint8Array, width: number, height: number, { quality, gray, segments }: Options): Uint8Array {
  const percent = Math.min(100, Math.max(1, Math.round(quality * 100)));
  const scale = percent < 50 ? 5000 / percent : 200 - 2 * percent;
  const steps = COARSENESS.map((value) => Math.min(255, Math.max(1, Math.floor((value * scale + 50) / 100))));
  const channels = gray ? 1 : 3;

  const segment = (marker: number, content: Uint8Array | number[]) => joinBytes([0xff, marker], u16(content.length + 2), content);
  const each = (numbers: (channel: number) => number[]) => Array.from({ length: channels }, (_, channel) => numbers(channel + 1)).flat();
  const heading = joinBytes(
    [0xff, 0xd8],
    segment(0xe0, joinBytes(latin1('JFIF\0'), [1, 1, 0, 0, 1, 0, 1, 0, 0])),
    ...segments.map(([marker, content]) => segment(marker, content)),
    segment(0xdb, [0, ...ZIGZAG.map((index) => steps[index]!)]),
    segment(0xc0, [8, ...u16(height), ...u16(width), channels, ...each((channel) => [channel, 0x11, 0])]),
    segment(0xc4, [0x00, ...FIRST.table]),
    segment(0xc4, [0x10, ...REST.table]),
    segment(0xda, [channels, ...each((channel) => [channel, 0]), 0, 63, 0]),
  );

  const out = new Bits();
  const block = new Float64Array(64);
  const previous = [0, 0, 0];
  for (let top = 0; top < height; top += 8) {
    for (let left = 0; left < width; left += 8) {
      for (let channel = 0; channel < channels; channel++) {
        readBlock(block, pixels, width, height, left, top, channel, gray);
        toFrequencies(block);
        writeBlock(out, block, steps, previous, channel);
      }
    }
  }
  return joinBytes(heading, out.finish(), [0xff, 0xd9]);
}

/** How bright a block is, or how far to blue or to red. Past the right and the bottom edge the last pixel is repeated. */
function readBlock(block: Float64Array, pixels: Uint8Array, width: number, height: number, left: number, top: number, channel: number, gray: boolean): void {
  for (let index = 0; index < 64; index++) {
    const at = (Math.min(top + (index >> 3), height - 1) * width + Math.min(left + (index & 7), width - 1)) * 4;
    const [red, green, blue] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
    if (gray) block[index] = green - 128;
    else if (channel === 0) block[index] = 0.299 * red + 0.587 * green + 0.114 * blue - 128;
    else if (channel === 1) block[index] = -0.168736 * red - 0.331264 * green + 0.5 * blue;
    else block[index] = 0.5 * red - 0.418688 * green - 0.081312 * blue;
  }
}

const half = new Float64Array(64);

/** First along the rows, then along the columns. */
function toFrequencies(block: Float64Array): void {
  if (block.every((value) => value === block[0])) {
    const only = block[0]! * 8;
    block.fill(0);
    block[0] = only;
    return;
  }
  for (const [from, to] of [[block, half], [half, block]] as const) {
    for (let row = 0; row < 8; row++) {
      for (let frequency = 0; frequency < 8; frequency++) {
        let sum = 0;
        for (let at = 0; at < 8; at++) sum += from[row * 8 + at]! * WAVES[frequency * 8 + at]!;
        to[frequency * 8 + row] = sum;
      }
    }
  }
}

function writeBlock(out: Bits, block: Float64Array, steps: number[], previous: number[], channel: number): void {
  const level = (index: number) => Math.round(block[ZIGZAG[index]!]! / steps[ZIGZAG[index]!]!);
  // The first one is the average, and is written as its difference from the block before.
  const average = level(0);
  out.number(FIRST, 0, average - previous[channel]!);
  previous[channel] = average;
  let zeros = 0;
  for (let index = 1; index < 64; index++) {
    const value = level(index);
    if (value === 0) {
      zeros++;
      continue;
    }
    for (; zeros > 15; zeros -= 16) out.write(REST.code[0xf0]!, REST.length[0xf0]!);
    out.number(REST, zeros << 4, value);
    zeros = 0;
  }
  if (zeros > 0) out.write(REST.code[0]!, REST.length[0]!);
}

/** Collects bits into bytes. */
class Bits {
  private bytes = new Uint8Array(1 << 16);
  private length = 0;
  private held = 0;
  private count = 0;

  /** A number is the code for how many bits it takes, then those bits. */
  number(table: Codes, prefix: number, value: number): void {
    const length = 32 - Math.clz32(Math.abs(value));
    this.write(table.code[prefix | length]!, table.length[prefix | length]!);
    if (length > 0) this.write(value < 0 ? value + (1 << length) - 1 : value, length);
  }

  write(value: number, length: number): void {
    this.held = (this.held << length) | value;
    this.count += length;
    while (this.count >= 8) {
      this.count -= 8;
      const byte = (this.held >>> this.count) & 0xff;
      this.push(byte);
      // After a byte of all ones a zero follows, or it would be read as a marker.
      if (byte === 0xff) this.push(0);
    }
    this.held &= (1 << this.count) - 1;
  }

  /** The last byte is filled up with ones. */
  finish(): Uint8Array {
    if (this.count > 0) this.write((1 << (8 - this.count)) - 1, 8 - this.count);
    return this.bytes.subarray(0, this.length);
  }

  private push(byte: number): void {
    if (this.length === this.bytes.length) {
      const larger = new Uint8Array(this.bytes.length * 2);
      larger.set(this.bytes);
      this.bytes = larger;
    }
    this.bytes[this.length++] = byte;
  }
}
