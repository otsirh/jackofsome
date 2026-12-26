import { bareJpeg, END, readPicture, readTables, TABLES, type Component, type Frame, type Listener, type Scan, type Segment } from './jpeg.ts';

/** Some of the columns: from the first number up to the second, without that one. */
export type Span = [from: number, to: number];

/**
 * The same JPEG, but with nothing in it of what cannot be seen. A JPEG is stored in blocks of 8 by 8 pixels. Those that can be
 * seen, if only in part, stay what they are to the last bit, because nothing is unpacked to pixels and packed once more. Each
 * of the others becomes an even square in the color of the nearest one that can be seen.
 *
 * `seenIn` is asked which columns can be seen in the rows from one up to another, with so many pixels `more` on all sides.
 *
 * Every step takes a moment, and the last one gives the JPEG. Or null, if it is not of this size, not all here, or of a rare kind.
 */
export function* blankJpeg(file: Uint8Array, width: number, height: number, seenIn: (top: number, bottom: number, more: number) => Span[]): Generator<void, Uint8Array | null> {
  // What was noted down in it is about all of the picture, and there may even be a small one among it.
  const bytes = bareJpeg(file, { profile: true });
  const frame = bytes && (yield* readPicture(bytes));
  if (!bytes || !frame || frame.width !== width || frame.height !== height) return null;
  // Every component must be here, and have a number of its own. What programs make of a file where that is not so, only they know.
  const numbers = new Set(frame.components.flatMap(({ id, firsts }) => (firsts ? [id] : [])));
  if (numbers.size < frame.components.length) return null;
  const writer = new Writer(bytes, blankFirsts(frame, seenIn));
  yield* readPicture(bytes, writer);
  return writer.result;
}

/** What is written of a component: the first value of each of its blocks, and whether the others are written too. */
interface Kept {
  firsts: Int32Array;
  isSeen: Uint8Array;
}

/** Finds out which blocks can be seen, and gives all others the first value of the nearest of those. */
function blankFirsts({ width, height, components }: Frame, seenIn: (top: number, bottom: number, more: number) => Span[]): Map<number, Kept> {
  const widest = Math.max(...components.map(({ inUnit }) => inUnit.across));
  const tallest = Math.max(...components.map(({ inUnit }) => inUnit.down));
  // Readers mix the pixels at an edge with the next ones. Where a color is stored for several pixels, they also mix it with those next to it.
  const more = 1 + Math.max(widest, tallest);
  return new Map(components.map(({ id, inUnit, all, firsts }) => {
    const [blockWidth, blockHeight] = [(8 * widest) / inUnit.across, (8 * tallest) / inUnit.down];
    const [columns, isSeen, blanked] = [all.across, new Uint8Array(all.across * all.down), new Int32Array(all.across * all.down)];
    const rows = Array.from({ length: all.down }, (_, row) => {
      const seen = isSeen.subarray(row * columns, (row + 1) * columns);
      // The blocks that only fill up the last units go with the ones next to them.
      const top = Math.min(row, Math.ceil(height / blockHeight) - 1) * blockHeight;
      for (const [from, to] of seenIn(top, top + blockHeight, more)) seen.fill(1, Math.floor(from / blockWidth), to >= width ? columns : Math.ceil(to / blockWidth));
      return seen;
    });
    nearestOf(rows, (row) => row.includes(1)).forEach((from, row) => {
      nearestOf([...rows[from]!], (seen) => seen === 1).forEach((other, column) => (blanked[row * columns + column] = firsts![from * columns + other]!));
    });
    return [id, { firsts: blanked, isSeen }];
  }));
}

/** For each place in a list, the nearest one that has what is asked for. Empty if none has. */
function nearestOf<Item>(items: Item[], has: (item: Item) => boolean): number[] {
  const found = items.flatMap((item, at) => (has(item) ? [at] : []));
  let next = 0;
  return found.length === 0 ? [] : items.map((_, at) => {
    while (next + 1 < found.length && found[next + 1]! - at <= at - found[next]!) next++;
    return found[next]!;
  });
}

/** Codes for a first value of any size that it can have. A program may have written only those that it needed. */
const FIRST_CODES = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const FIRST = (() => {
  const tables: Uint16Array[] = [];
  readTables(Uint8Array.of(0, ...FIRST_CODES), 0, 1 + FIRST_CODES.length, tables);
  return codesOf(tables[0]!);
})();

/** For each symbol its code and, above that, how long the code is. Zero if there is none. */
function codesOf(table: Uint16Array): Uint32Array {
  const codes = new Uint32Array(256);
  for (let at = 0; at < table.length && table[at]! > 0;) {
    const length = table[at]! >> 8;
    codes[table[at]! & 255] = (length << 16) | (at >> (16 - length));
    at += 1 << (16 - length);
  }
  return codes;
}

/** Writes a JPEG again while it is read, and leaves out the values of the blocks that cannot be seen. */
class Writer implements Listener {
  private readonly out: Output;
  /** Whether there was a code for all that had to be written. Those in the file are for what was in it. */
  private isWhole = true;
  private frame!: Frame;
  private about!: Scan;
  private codes!: Uint32Array;
  private readonly allCodes = new Map<Uint16Array, Uint32Array>();
  /** For each component, the first value that was written last. */
  private readonly before = new Map<Component, number>();
  private isSeen = false;
  /** So many blocks in a row have nothing new in this scan, or nothing more, and that is not written yet. */
  private empty = 0;

  constructor(private readonly bytes: Uint8Array, private readonly kept: ReadonlyMap<number, Kept>) {
    this.out = new Output(bytes.length);
    this.out.put(bytes.subarray(0, 2));
  }

  get result(): Uint8Array | null {
    this.out.put([0xff, END]);
    return this.isWhole ? this.out.written : null;
  }

  segment({ marker, from, to }: Segment): void {
    if (marker !== TABLES) return this.out.put(this.bytes.subarray(from, to));
    // The other codes stay, because what is written in them is copied.
    const tables: number[] = [];
    for (let at = from + 4; at + 17 <= to;) {
      const end = at + 17 + this.bytes.subarray(at + 1, at + 17).reduce((sum, count) => sum + count, 0);
      tables.push(this.bytes[at]!, ...(this.bytes[at]! < 16 ? FIRST_CODES : this.bytes.subarray(at + 1, end)));
      at = end;
    }
    this.out.put([0xff, TABLES, (tables.length + 2) >> 8, (tables.length + 2) & 255, ...tables]);
  }

  scan(scan: Scan, frame: Frame): void {
    this.about = scan;
    this.frame = frame;
  }

  block(component: Component, at: number, codes: Uint16Array): void {
    const { start, end, low, again } = this.about;
    const { firsts, isSeen } = this.kept.get(component.id)!;
    if (!this.allCodes.has(codes)) this.allCodes.set(codes, codesOf(codes));
    this.codes = this.allCodes.get(codes)!;
    this.isSeen = isSeen[at] === 1;
    const first = firsts[at]! >> low;
    if (start === 0 && again) {
      this.out.write(first & 1, 1);
    } else if (start === 0) {
      const more = first - (this.before.get(component) ?? 0);
      this.before.set(component, first);
      const size = 32 - Math.clz32(Math.abs(more));
      this.write(FIRST, size);
      this.out.write(more < 0 ? more + (1 << size) - 1 : more, size);
    }
    if (!this.isSeen && end > 0) this.addEmpty();
  }

  value(symbol: number, bits: number): void {
    if (!this.isSeen) return;
    this.writeEmpty();
    this.write(this.codes, symbol);
    this.out.write(bits, symbol & 15);
  }

  bit(bit: number): void {
    if (!this.isSeen) return;
    // Those of a block with nothing new stand right behind the code that says so.
    this.writeEmpty();
    this.out.write(bit, 1);
  }

  end(): void {
    if (this.isSeen) this.addEmpty();
  }

  restart(marker: number): void {
    this.finish();
    this.out.put([0xff, marker]);
  }

  finish(): void {
    this.writeEmpty();
    this.out.close();
    this.before.clear();
  }

  private addEmpty(): void {
    this.empty++;
    // Only a progressive picture has codes for several blocks at once.
    if (!this.frame.progressive) this.writeEmpty();
  }

  private writeEmpty(): void {
    while (this.empty > 0) {
      // Each of these codes is for so many blocks up to twice as many. There may not be one for every number.
      let size = Math.min(14, 31 - Math.clz32(this.empty));
      while (size > 0 && this.codes[size << 4] === 0) size--;
      const blocks = Math.min(this.empty, 2 ** (size + 1) - 1);
      this.write(this.codes, size << 4);
      this.out.write(blocks - 2 ** size, size);
      this.empty -= blocks;
    }
  }

  private write(codes: Uint32Array, symbol: number): void {
    const code = codes[symbol];
    if (!code) this.isWhole = false;
    else this.out.write(code & 0xffff, code >> 16);
  }
}

/** Collects bytes, and bits in between. */
class Output {
  private bytes: Uint8Array;
  private length = 0;
  private held = 0;
  private count = 0;

  constructor(length: number) {
    this.bytes = new Uint8Array(length);
  }

  get written(): Uint8Array {
    return this.bytes.slice(0, this.length);
  }

  put(bytes: ArrayLike<number>): void {
    this.makeRoom(bytes.length);
    this.bytes.set(bytes, this.length);
    this.length += bytes.length;
  }

  /** Behind a byte of all ones stands a zero, so that it is not taken for a marker. */
  write(bits: number, length: number): void {
    this.held = (this.held << length) | bits;
    this.count += length;
    while (this.count >= 8) {
      this.count -= 8;
      const byte = (this.held >> this.count) & 255;
      this.makeRoom(2);
      this.bytes[this.length++] = byte;
      if (byte === 255) this.bytes[this.length++] = 0;
    }
  }

  /** Fills up the last byte with ones. */
  close(): void {
    if (this.count > 0) this.write(255 >> this.count, 8 - this.count);
  }

  private makeRoom(length: number): void {
    if (this.length + length <= this.bytes.length) return;
    const more = new Uint8Array(2 * (this.length + length));
    more.set(this.bytes);
    this.bytes = more;
  }
}
