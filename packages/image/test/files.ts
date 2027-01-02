/** Small picture files of every kind, written byte by byte, so that a test can break them where it likes. */
import { crc32, deflateSync } from 'node:zlib';

type Part = string | number[] | Uint8Array;

export function join(...parts: Part[]): Uint8Array<ArrayBuffer> {
  const chunks = parts.map((part) => (typeof part === 'string' ? new TextEncoder().encode(part) : Uint8Array.from(part)));
  const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

export const u16 = (value: number) => [value >> 8, value & 255];
export const u32 = (value: number) => [value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255];
/** The same with the small end first, as GIF, BMP and WebP have it. */
const low16 = (value: number) => u16(value).reverse();
const low32 = (value: number) => u32(value).reverse();
export const zeros = (length: number) => new Uint8Array(length);

/** Numbers from 0 up to `below`, the same ones on every run. */
export function dice(seed = 1): (below: number) => number {
  return (below) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % below;
  };
}

/** Bytes that do not pack, and none of them zero: what a picture's data looks like. */
export function noise(length: number, seed = 1): Uint8Array {
  const next = dice(seed);
  return zeros(length).map(() => 1 + next(255));
}

// ------------------------------------------------------------------- JPEG

export const segment = (marker: number, ...content: Part[]) => {
  const body = join(...content);
  return join([0xff, marker], u16(body.length + 2), body);
};
export const END = [0xff, 0xd9];

export interface JpegOptions {
  width?: number;
  height?: number;
  /** For each component, how many of its blocks make up a unit, across and down. */
  sampling?: [across: number, down: number][];
  /** One scan with every component in it, one for each, or many that go from rough to fine. */
  scans?: 'together' | 'apart' | 'progressive';
  /** How many units there are between two restarts. */
  restart?: number;
  /** Segments in front of the picture's own, such as a camera's notes. */
  notes?: Uint8Array[];
  /** How many of a block's 64 values are not zero, at most. */
  detail?: number;
  /** The last value of no block is zero, and there is no code for a block that ends before it. */
  toTheEnd?: boolean;
  /** Nothing but one shade, as on blank paper. */
  blank?: boolean;
  /** The very last unit is not there. */
  lacksLast?: boolean;
  seed?: number;
  /** Which blocks have something else in them, by the pixels that they take up. All the others are the same without this. */
  other?: (left: number, top: number, right: number, bottom: number) => boolean;
}

/** How many codes there are of each length, from one bit up: a few short ones, more long ones, and some of the longest there can be. */
const COUNTS = [0, 0, 2, 0, 6, 0, 8, 0, 90, 0, 0, 0, 0, 0, 0, 150];
/** What the codes stand for, the most usual first: how far off a block's first value is, and for the others how many zeros precede a value of which size. */
const FIRST = Array.from({ length: 12 }, (_, size) => size);
const REST = Array.from({ length: 256 }, (_, symbol) => symbol).filter((symbol) => (symbol & 15) <= 10)
  .sort((a, b) => (a >> 4) + 3 * (a & 15) - (b >> 4) - 3 * (b & 15));

type Codes = Map<number, [code: number, length: number]>;

function codesFor(symbols: number[]): { counts: number[]; codes: Codes } {
  const codes: Codes = new Map();
  let code = 0;
  const counts = COUNTS.map((most, index) => {
    const count = Math.min(most, symbols.length - codes.size);
    for (let left = count; left > 0; left--) codes.set(symbols[codes.size]!, [code++, index + 1]);
    code <<= 1;
    return count;
  });
  return { counts, codes };
}

const sizeOf = (value: number) => 32 - Math.clz32(Math.abs(value));

/** The data of a scan. A byte of 0xff gets a zero after it, so that it is not taken for a marker. */
class Data {
  readonly bytes: number[] = [];
  private held = 1;
  put(value: number, length: number): void {
    for (let bit = length - 1; bit >= 0; bit--) {
      this.held = (this.held << 1) | ((value >> bit) & 1);
      if (this.held < 256) continue;
      this.bytes.push(this.held & 255, ...(this.held === 511 ? [0] : []));
      this.held = 1;
    }
  }
  code(codes: Codes, symbol: number): void {
    this.put(...codes.get(symbol)!);
  }
  /** A number in as few bits as it takes. The code before it has told how many. */
  value(value: number): void {
    this.put(value < 0 ? value - 1 : value, sizeOf(value));
  }
  /** Ones up to the end of the byte. */
  close(): void {
    while (this.held > 1) this.put(1, 1);
  }
}

/** A JPEG of noise. Every decoder opens it. */
export function jpeg({ width = 70, height = 50, sampling = [[2, 2], [1, 1], [1, 1]], scans = 'together', restart = 0, notes = [], detail = 12, toTheEnd = false, blank = false, lacksLast = false, seed = 1, other }: JpegOptions = {}): Uint8Array<ArrayBuffer> {
  const [next, nextOther] = [dice(seed), dice(seed + 1)];
  const makeBlock = (next: (below: number) => number) => {
    const block = Array<number>(64).fill(0);
    if (blank) return block;
    block[0] = next(400) - 200;
    for (let left = next(detail + 1); left > 0; left--) block[1 + (next(64) * next(64) >> 6) % 63] = next(31) - 15;
    if (toTheEnd) block[63] = 1;
    return block;
  };
  const first = codesFor(FIRST);
  const symbols = toTheEnd ? REST.filter((symbol) => symbol > 0) : REST;
  const rest = codesFor(symbols);
  const widest = Math.max(...sampling.map(([across]) => across));
  const tallest = Math.max(...sampling.map(([, down]) => down));
  const units = { across: Math.ceil(width / (8 * widest)), down: Math.ceil(height / (8 * tallest)) };
  const components = sampling.map(([across, down], index) => {
    const columns = units.across * across;
    const [blockWidth, blockHeight] = [(8 * widest) / across, (8 * tallest) / down];
    const blocks = Array.from({ length: columns * units.down * down }, (_, at) => {
      const [left, top] = [(at % columns) * blockWidth, Math.floor(at / columns) * blockHeight];
      const block = makeBlock(next);
      return other?.(left, top, left + blockWidth, top + blockHeight) ? makeBlock(nextOther) : block;
    });
    // In a scan of its own a component has no more blocks than its part of the picture takes.
    return { id: index + 1, across, down, columns, blocks, own: { across: Math.ceil(Math.ceil((width * across) / widest) / 8), down: Math.ceil(Math.ceil((height * down) / tallest) / 8) } };
  });
  type Component = (typeof components)[number];

  /** The values from one place to another of every block, without their last `low` bits. If `refine`, only the last bit of what is left, since the others came before. */
  const scan = (parts: Component[], from = 0, to = 63, low = 0, refine = false): Uint8Array => {
    const data = new Data();
    const before = new Map<Component, number>();
    /** Blocks in a row with nothing left in them, and the bits that still belong to them. */
    let ended = 0;
    let owed: number[] = [];
    const endBlocks = () => {
      if (ended === 0) return;
      const size = sizeOf(ended) - 1;
      data.code(rest.codes, size << 4);
      data.put(ended, size);
      for (const bit of owed) data.put(bit, 1);
      [ended, owed] = [0, []];
    };

    const writeFirst = (part: Component, block: number[]) => {
      const value = block[0]! >> low;
      if (refine) return data.put(value & 1, 1);
      const off = value - (before.get(part) ?? 0);
      before.set(part, value);
      data.code(first.codes, sizeOf(off));
      data.value(off);
    };
    const writeRest = (block: number[]) => {
      const values = block.map((value) => Math.sign(value) * (Math.abs(value) >> low));
      const last = values.findLastIndex((value, at) => at <= to && Math.abs(value) === 1);
      let run = 0;
      let bits: number[] = [];
      for (let at = Math.max(1, from); at <= to; at++) {
        const value = values[at]!;
        if (value === 0) {
          run++;
          continue;
        }
        while (run > 15 && (!refine || at <= last)) {
          endBlocks();
          data.code(rest.codes, 0xf0);
          for (const bit of bits) data.put(bit, 1);
          [run, bits] = [run - 16, []];
        }
        if (refine && Math.abs(value) > 1) {
          bits.push(Math.abs(value) & 1);
          continue;
        }
        endBlocks();
        data.code(rest.codes, (run << 4) | sizeOf(value));
        data.value(value);
        for (const bit of bits) data.put(bit, 1);
        [run, bits] = [0, []];
      }
      if (run === 0 && bits.length === 0) return;
      ended++;
      owed.push(...bits);
      // Only a progressive picture has a code for several blocks at once.
      if (scans !== 'progressive' || ended === 0x7fff) endBlocks();
    };

    const alone = parts.length === 1 ? parts[0]! : null;
    const { across, down } = alone ? alone.own : units;
    const isLast = parts.at(-1) === components.at(-1) && to === 63 && low === 0;
    for (let unit = 0; unit < across * down - (isLast && lacksLast ? 1 : 0); unit++) {
      if (restart && unit > 0 && unit % restart === 0) {
        endBlocks();
        data.close();
        data.bytes.push(0xff, 0xd0 + ((unit / restart - 1) % 8));
        before.clear();
      }
      const [x, y] = [unit % across, Math.floor(unit / across)];
      for (const part of parts) {
        for (let inner = 0; inner < (alone ? 1 : part.across * part.down); inner++) {
          const column = alone ? x : x * part.across + (inner % part.across);
          const row = alone ? y : y * part.down + Math.floor(inner / part.across);
          const block = part.blocks[row * part.columns + column]!;
          if (from === 0) writeFirst(part, block);
          if (to > 0) writeRest(block);
        }
      }
    }
    endBlocks();
    data.close();
    return join(segment(0xda, [parts.length, ...parts.flatMap(({ id }) => [id, 0]), from, to, ((refine ? low + 1 : 0) << 4) | low]), data.bytes);
  };

  const written = {
    together: () => [scan(components)],
    apart: () => components.map((component) => scan([component])),
    progressive: () => [
      scan(components, 0, 0, 1),
      ...components.flatMap((component) => [scan([component], 1, 5, 2), scan([component], 6, 63, 2)]),
      ...components.map((component) => scan([component], 1, 63, 1, true)),
      scan(components, 0, 0, 0, true),
      ...components.map((component) => scan([component], 1, 63, 0, true)),
    ],
  }[scans]();
  const [luminance, ...others] = written;
  return join(
    [0xff, 0xd8], ...notes,
    segment(0xdb, [0], zeros(64).fill(4)),
    segment(scans === 'progressive' ? 0xc2 : 0xc0, [8], u16(height), u16(width), [components.length], components.flatMap(({ id, across, down }) => [id, (across << 4) | down, 0])),
    // Two tables in one segment, as many programs write them.
    segment(0xc4, [0x00], first.counts, FIRST, [0x10], rest.counts, symbols),
    ...(restart ? [segment(0xdd, u16(restart))] : []),
    luminance!,
    // Between scans there may be more tables.
    ...others.flatMap((data) => [segment(0xc4, [0x10], rest.counts, symbols), data]),
    END,
  );
}

// -------------------------------------------------------------------- PNG

export const pngChunk = (type: string, ...content: Part[]) => {
  const body = join(type, ...content);
  return join(u32(body.length - 4), body, u32(crc32(body)));
};

/** Noise in three colours, packed into chunks of this size. `before` goes in front of the picture, and `after` behind it, in front of the end. */
export function png({ size = 1000, before = [] as Uint8Array[], after = [] as Uint8Array[] } = {}): Uint8Array<ArrayBuffer> {
  const [width, height] = [40, 30];
  const packed = deflateSync(join(...Array.from({ length: height }, (_, y) => join([0], noise(width * 3, y + 1)))));
  const parts = Array.from({ length: Math.ceil(packed.length / size) }, (_, index) => pngChunk('IDAT', packed.subarray(index * size, (index + 1) * size)));
  return join([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], pngChunk('IHDR', u32(width), u32(height), [8, 2, 0, 0, 0]), ...before, ...parts, ...after, pngChunk('IEND'));
}

/** The same picture and nothing else, but that its colors are sRGB. */
export const pngAlone = (size?: number) => png({ size, before: [pngChunk('sRGB', [0])] });

/** What a PNG that moves says in front of its picture: how many frames there will be. */
export const pngFrames = (count: number) => pngChunk('acTL', u32(count), u32(0));
/** The place and the time of a frame. In front of the picture it makes that the first one. */
export const pngFrameHead = () => pngChunk('fcTL', zeros(26));
/** A second frame, for a PNG that moves. */
export const pngFrame = () => join(pngFrameHead(), pngChunk('fdAT', u32(1), noise(300)));
export const pngRemark = (text: string) => pngChunk('tEXt', 'Comment', [0], text);

// -------------------------------------------------------------------- GIF

const GIF_SIZE = { width: 200, height: 150 };

/** One frame of a GIF. Its codes grow to twelve bits. Then they start over, or go on with what they stand for by then: programs do either. */
export function gifFrame(seed = 1, { goOn = false, rows = GIF_SIZE.height } = {}): Uint8Array {
  const { width, height } = GIF_SIZE;
  const next = dice(seed);
  const pixels = Array.from({ length: width * rows }, () => next(4));
  const known = new Map<string, number>();
  const bytes: number[] = [];
  let [held, count, wide] = [0, 0, 3];
  const put = (code: number) => {
    held |= code << count;
    for (count += wide; count >= 8; count -= 8, held >>>= 8) bytes.push(held & 255);
  };
  let start = '';
  const codeOf = (run: string) => (run.length === 1 ? Number(run) : known.get(run)!);
  put(4);
  for (const pixel of pixels) {
    const longer = start + pixel;
    if (longer.length === 1 || known.has(longer)) {
      start = longer;
      continue;
    }
    put(codeOf(start));
    // Four pixels, a code to start over and one for the end come before the first run that gets a code.
    const code = known.size + 6;
    if (code === 4095 && !goOn) {
      put(4);
      known.clear();
      wide = 3;
    } else if (code < 4096) {
      known.set(longer, code);
      if (code === 1 << wide) wide++;
    }
    start = String(pixel);
  }
  put(codeOf(start));
  put(5);
  if (count > 0) bytes.push(held & 255);
  const blocks: Part[] = [];
  for (let at = 0; at < bytes.length; at += 255) blocks.push([Math.min(255, bytes.length - at)], bytes.slice(at, at + 255));
  return join([0x21, 0xf9, 4, 0, 10, 0, 0, 0], [0x2c, 0, 0, 0, 0], low16(width), low16(height), [0], [2], ...blocks, [0]);
}

/** What stands before the frames: the size, four colours and a remark. */
export const gifHead = () => join('GIF89a', low16(GIF_SIZE.width), low16(GIF_SIZE.height), [0x81, 0, 0], noise(12), [0x21, 0xfe, 5], 'hello', [0]);
export const gif = (...frames: Uint8Array[]) => join(gifHead(), ...frames, [0x3b]);

// -------------------------------------------------------------------- BMP

export interface BmpOptions {
  width?: number;
  height?: number;
  bits?: number;
  /** How the pixels are packed: 0 for not at all. */
  packing?: number;
  /** The heading of OS/2, a good deal shorter. */
  old?: boolean;
}

/** Rows from the bottom up, or from the top down if the height is negative. Each is filled up to a multiple of four bytes. */
export function bmp({ width = 33, height = 20, bits = 24, packing = 0, old = false }: BmpOptions = {}): Uint8Array<ArrayBuffer> {
  const row = Math.ceil((width * bits) / 8);
  const rows = Array.from({ length: Math.abs(height) }, (_, y) => join(noise(row, y + 1), zeros(-row & 3)));
  const head = old ? join(low32(12), low16(width), low16(height), low16(1), low16(bits)) : join(low32(40), low32(width), low32(height), low16(1), low16(bits), low32(packing), zeros(20));
  const from = 14 + head.length;
  return join('BM', low32(from + rows.reduce((sum, { length }) => sum + length, 0)), zeros(4), low32(from), head, ...rows);
}

// ------------------------------------------------------------------- WebP

const piece = (type: string, content: Uint8Array) => join(type, low32(content.length), content, zeros(content.length & 1));
export const webp = (...pieces: [type: string, content: Uint8Array][]) => {
  const body = join('WEBP', ...pieces.map(([type, content]) => piece(type, content)));
  return join('RIFF', low32(body.length), body);
};

// --------------------------------------------------------- HEIC and AVIF

export function box(type: string, ...content: Part[]): Uint8Array<ArrayBuffer> {
  const body = join(...content);
  return join(u32(body.length + 8), type, body);
}
export const ftyp = (...brands: string[]) => box('ftyp', brands[0]!, u32(0), ...brands.slice(1));
export const VERSION = u32(0);

export interface Item {
  id: number;
  data: Uint8Array;
  /** The items that this one is put together from, or that it says something about. */
  refers?: { how: 'dimg' | 'auxl' | 'thmb' | 'cdsc'; to: number[] }[];
  /** Kept among the descriptions, away from the pictures. */
  inside?: boolean;
  /** Without a length, which means all that is left of the file. */
  toTheEnd?: boolean;
}

export interface HeifOptions {
  /** Numbers written the way that very large files need them. */
  wide?: boolean;
  /** What the layers in the file are for, by the names that HEIC and AVIF have for that. */
  layers?: string[];
}

/** A file whose main picture is the item `primary`. The items' data stands in the order they are given in. */
export function heif(brands: string[], primary: number, items: Item[], { wide = false, layers = [] }: HeifOptions = {}): Uint8Array<ArrayBuffer> {
  const number = wide ? u32 : u16;
  const inside = items.filter((item) => item.inside);
  const outside = items.filter((item) => !item.inside);
  const meta = (start: number) => {
    const places = new Map<Item, number>();
    for (const [list, from] of [[outside, start], [inside, 0]] as const) {
      let at = from;
      for (const item of list) {
        places.set(item, at);
        at += item.data.length;
      }
    }
    const links = items.flatMap(({ id, refers = [] }) => refers.map(({ how, to }) => box(how, number(id), u16(to.length), ...to.map(number))));
    return box(
      'meta', VERSION, box('hdlr', VERSION, 'pict'),
      box('pitm', [wide ? 1 : 0, 0, 0, 0], number(primary)),
      box('iref', [wide ? 1 : 0, 0, 0, 0], ...links),
      box('iprp', box('ipco', box('ispe', VERSION, u32(64), u32(64)), ...layers.map((name) => box('auxC', VERSION, name, [0])))),
      box('idat', ...inside.map(({ data }) => data)),
      // A place of eight bytes, half of it in a base for the whole item, or a place of four bytes alone.
      box('iloc', [wide ? 2 : 1, 0, 0, 0], wide ? [0x84, 0x40] : [0x44, 0x00], number(items.length), ...items.map((item) => {
        const place = places.get(item)!;
        const where = wide ? join(u32(place >> 1), u16(1), u32(0), u32((place + 1) >> 1)) : join(u16(1), u32(place));
        return join(number(item.id), u16(item.inside ? 1 : 0), u16(0), where, u32(item.toTheEnd ? 0 : item.data.length));
      })),
    );
  };
  const head = ftyp(...brands);
  return join(head, meta(head.length + meta(0).length + 8), box('mdat', ...outside.map(({ data }) => data)));
}

/**
 * The film in a HEIC or an AVIF that moves, laid out as Apple's encoder does it, with a track for each of these numbers
 * of frames. The frames themselves are elsewhere in the file.
 */
export const film = (...tracks: number[]) => box('moov', box('mvhd', VERSION, zeros(96)), ...tracks.map((frames) => box(
  'trak', box('tkhd', VERSION, zeros(80)), box('mdia', box('mdhd', VERSION, zeros(20)), box('hdlr', VERSION, zeros(4), 'pict', zeros(13)), box(
    'minf', box('vmhd', VERSION, zeros(8)),
    box('stbl', box('stsd', VERSION, u32(0)), box('stts', VERSION, u32(1), u32(frames), u32(40)), box('stsz', VERSION, u32(0), u32(frames), ...Array.from({ length: frames }, () => u32(400)))),
  )),
)));
