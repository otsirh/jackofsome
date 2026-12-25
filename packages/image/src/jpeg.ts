/**
 * What can be told about a JPEG from its bytes. It is a row of segments: two bytes of marker,
 * two of length, then the content, up to where the picture data starts. The data is packed bit by
 * bit, and may go on in further scans, each with segments of its own before it.
 */

const START = 0xd8;
const END = 0xd9;
const TABLES = 0xc4;
const RESTARTS = 0xdd;
/** Opens a scan: what follows this segment is picture data. */
export const DATA = 0xda;
/** Stands in the picture data itself. A reader that lost its way starts afresh from there. */
const isRestart = (marker: number) => marker >= 0xd0 && marker <= 0xd7;
/** Every marker that describes the picture's frame, in a way that browsers read or not. */
export const isFrame = (marker: number) => marker >= 0xc0 && marker <= 0xcf && marker !== TABLES && marker !== 0xc8 && marker !== 0xcc;

export interface Segment {
  marker: number;
  from: number;
  to: number;
}

/** The segments from the first on, or from another place, up to and including the one that opens the picture data. */
export function* segments(bytes: Uint8Array, at = 2): Generator<Segment> {
  if (bytes[0] !== 0xff || bytes[1] !== START) return;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return;
    const marker = bytes[at + 1]!;
    // Any number of these may stand before a marker.
    if (marker === 0xff) {
      at++;
      continue;
    }
    const to = at + 2 + number(bytes, at + 2);
    if (to < at + 4 || to > bytes.length) return;
    yield { marker, from: at, to };
    if (marker === DATA) return;
    at = to;
  }
}

const number = (bytes: Uint8Array, at: number) => (bytes[at]! << 8) | bytes[at + 1]!;

/** Where the bytes end if the zeros after the last of the others are not counted. A copy that stopped may leave those. */
export function contentEnd(bytes: Uint8Array): number {
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  return end;
}

/**
 * The JPEG if its picture is all there, or null if the file ends too soon. One that lacks only the marker of its
 * end is whole, and gets that marker: there are many such files, and some browsers lose their last rows or refuse them.
 * What is not a JPEG, or cannot be followed as one, is left for a browser to make sense of.
 */
export function wholeJpeg(bytes: Uint8Array): Uint8Array | null {
  if (bytes[0] !== 0xff || bytes[1] !== START) return bytes;
  let at = 2;
  let data = false;
  for (const { marker, to } of segments(bytes)) {
    at = to;
    data = marker === DATA;
  }
  if (!data) return isCutAt(bytes, at) ? null : bytes;
  // Behind the first data this marker always means the end. In the notes in front of it there may be a small picture with an end of its own.
  // Looked for from the back, where it nearly always stands.
  for (let found = bytes.lastIndexOf(0xff); found >= at; found = bytes.lastIndexOf(0xff, found - 1)) {
    if (bytes[found + 1] === END) return bytes;
  }
  const end = endOfPicture(bytes);
  // Zeros can be read as picture data too, but no picture ends among them with more to follow.
  if (end === null || (end < bytes.length && end > contentEnd(bytes) + 1)) return null;
  const whole = new Uint8Array(end + 2);
  whole.set(bytes.subarray(0, end));
  whole.set([0xff, END], end);
  return whole;
}

/** Whether the file ends here, where a segment should be, or within the one that starts here. */
const isCutAt = (bytes: Uint8Array, at: number) => bytes[at] === 0xff || at >= contentEnd(bytes);

/** What cameras and programs note (EXIF, XMP, a colour profile), and a remark in plain words. */
const isNote = (marker: number) => (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;

/**
 * The JPEG with its picture and nothing else, or null if it cannot be followed to that. The same bytes if there is nothing else.
 *
 * What is left out may say who took the photo, where, and who is on it. It may even show what is not on it any more: cameras
 * put a small picture among their notes, and programs that cut or paint over the large one do not always change that. Behind the
 * end there may be another picture, or a few seconds of film. The colour profile is kept only if `profile` asks for it.
 */
export function bareJpeg(bytes: Uint8Array, { profile = false } = {}): Uint8Array | null {
  const kept = [bytes.subarray(0, 2)];
  let marker = 0;
  let at = 2;
  for (const segment of segments(bytes)) {
    kept.push(needed(bytes, segment, profile));
    ({ marker, to: at } = segment);
  }
  if (marker !== DATA) return null;
  // More scans may follow, each with segments of its own in front of it.
  let from = at;
  for (at = nextMarker(bytes, at); at + 1 < bytes.length && bytes[at + 1] !== END; at = nextMarker(bytes, at)) {
    marker = bytes[at + 1]!;
    const to = at + 2 + number(bytes, at + 2);
    // In a damaged picture a marker may turn up that is none. Then no other stands where it says that its segment ends.
    const isSegment = !isRestart(marker) && (to === bytes.length || bytes[to] === 0xff);
    if (isSegment && isNote(marker)) {
      kept.push(bytes.subarray(from, at));
      from = to;
    }
    at = isSegment ? to : at + 2;
  }
  kept.push(bytes.subarray(from, at + 2));
  return onePiece(kept, bytes);
}

/** The parts that are kept of a file, one after another. The file itself if that is all of it. */
export function onePiece(kept: Uint8Array[], file: Uint8Array): Uint8Array {
  const size = kept.reduce((sum, part) => sum + part.length, 0);
  if (size === file.length) return file;
  const piece = new Uint8Array(size);
  let at = 0;
  for (const part of kept) {
    piece.set(part, at);
    at += part.length;
  }
  return piece;
}

/** What the picture needs of a segment in front of it. Of the notes that is JFIF's and Adobe's, which say how the colours are stored. */
function needed(bytes: Uint8Array, { marker, from, to }: Segment, profile: boolean): Uint8Array {
  const starts = (text: string) => [...text].every((letter, index) => bytes[from + 4 + index] === letter.charCodeAt(0));
  if (!isNote(marker) || (profile && marker === 0xe2 && starts('ICC_PROFILE\0'))) return bytes.subarray(from, to);
  const size = marker === 0xe0 && starts('JFIF\0') ? 18 : marker === 0xee && starts('Adobe') ? 16 : 0;
  const note = bytes.slice(from, Math.min(to, from + size));
  if (size > 0) note.set([0, note.length - 2], 2);
  // In JFIF's a small picture may follow, and the last two bytes say how large that one is.
  return note.fill(0, 16);
}

// ------------------------------------------------- reading the picture data

interface Component {
  id: number;
  /** How many of its blocks there are in each unit of the picture, and how many in a scan of its own. */
  inUnit: number;
  alone: number;
  /** For each of the 64 values of a block, how many of its last bits no scan has told yet. */
  untold: Uint8Array;
  /** In a progressive picture, a bit for each value of each block, set once the value is not zero. From then on every scan has a bit for it. */
  known: Uint32Array | null;
}

interface Frame {
  units: number;
  progressive: boolean;
  components: Component[];
}

/**
 * Where the picture data ends, or null if the file ends before it does. A place where it stops looks like any other,
 * so the only way to tell is to follow the data through every block of every scan. Where that cannot be done, because
 * the file is damaged or of a rare kind, the data is taken to go on up to the end of the file.
 */
function endOfPicture(bytes: Uint8Array): number | null {
  const data = new Bits(bytes);
  const tables: Uint16Array[] = [];
  let frame: Frame | null = null;
  let interval = 0;
  for (let at = 2; ; at = nextMarker(bytes, data.end)) {
    let scan: Segment | null = null;
    for (const segment of segments(bytes, at)) {
      const { marker, from, to } = segment;
      if (marker === TABLES) readTables(bytes, from + 4, to, tables);
      else if (marker === RESTARTS) interval = number(bytes, from + 4);
      else if (isFrame(marker)) frame = readFrame(bytes, segment);
      else if (marker === DATA) scan = segment;
      at = to;
    }
    if (!scan) return isCutAt(bytes, at) ? null : bytes.length;
    if (!frame) return bytes.length;
    // Every block takes at least a bit.
    if (!(frame.units > 0 && frame.units <= bytes.length * 8)) return null;
    if (!readScan(bytes, scan, frame, tables, interval, data)) {
      // The file is over if nothing follows but what may be the start of a marker.
      return bytes.subarray(data.at, contentEnd(bytes)).every((byte) => byte === 0xff) ? null : bytes.length;
    }
    if (frame.components.every(({ untold }) => untold.every((bits) => bits === 0))) return data.end;
  }
}

/** Null for a frame of a kind that no browser reads. */
function readFrame(bytes: Uint8Array, { marker, from }: Segment): Frame | null {
  if (marker > 0xc2) return null;
  const [height, width] = [number(bytes, from + 5), number(bytes, from + 7)];
  const listed = Array.from({ length: bytes[from + 9]! }, (_, index) => {
    const at = from + 10 + index * 3;
    return { id: bytes[at]!, across: bytes[at + 1]! >> 4, down: bytes[at + 1]! & 15 };
  });
  const widest = Math.max(...listed.map(({ across }) => across));
  const tallest = Math.max(...listed.map(({ down }) => down));
  return {
    units: Math.ceil(width / (8 * widest)) * Math.ceil(height / (8 * tallest)),
    progressive: marker === 0xc2,
    components: listed.map(({ id, across, down }) => {
      const alone = Math.ceil(Math.ceil((width * across) / widest) / 8) * Math.ceil(Math.ceil((height * down) / tallest) / 8);
      return { id, inUnit: across * down, alone, untold: new Uint8Array(64).fill(255), known: null };
    }),
  };
}

/** For any sixteen bits, the symbol whose code they start with and, above it, the length of that code. Zero if they start with none. */
function readTables(bytes: Uint8Array, at: number, to: number, tables: Uint16Array[]): void {
  while (at + 17 <= to) {
    // Which table this is, how many codes there are of each length, and the symbols. The codes themselves follow from that.
    const table = (tables[bytes[at]!] = new Uint16Array(1 << 16));
    const counts = bytes.subarray(at + 1, at + 17);
    at += 17;
    let filled = 0;
    for (let length = 1; length <= 16; length++) {
      for (let left = counts[length - 1]!; left > 0; left--) table.fill((length << 8) | bytes[at++]!, filled, (filled += 1 << (16 - length)));
    }
  }
}

const NO_CODES = new Uint16Array(1 << 16);

/** Follows a scan through all of its blocks. False if the data ends before they do, or is not what it should be. */
function readScan(bytes: Uint8Array, { from, to }: Segment, frame: Frame, tables: Uint16Array[], interval: number, data: Bits): boolean {
  data.start(to);
  const parts: { component: Component; first: Uint16Array; others: Uint16Array }[] = [];
  let at = from + 5;
  for (let left = bytes[from + 4]!; left > 0; left--, at += 2) {
    const component = frame.components.find(({ id }) => id === bytes[at]);
    if (!component) return false;
    if (frame.progressive) component.known ??= new Uint32Array(component.alone * 2);
    parts.push({ component, first: tables[bytes[at + 1]! >> 4] ?? NO_CODES, others: tables[16 + (bytes[at + 1]! & 15)] ?? NO_CODES });
  }
  // A progressive picture comes in many scans. Each tells only some of a block's values, and of those only some of the bits.
  const [start, end, bits] = frame.progressive ? [bytes[at]!, bytes[at + 1]!, bytes[at + 2]!] : [0, 63, 0];
  const again = bits >> 4 > 0;

  // In a scan of its own a component has no blocks that only fill up the last units.
  const alone = parts.length === 1;
  const units = alone ? parts[0]!.component.alone : frame.units;
  /** How many of the blocks to come have nothing more in this scan. */
  let empty = 0;
  for (let unit = 0; unit < units; unit++) {
    if (interval > 0 && unit > 0 && unit % interval === 0) {
      // Here stands a marker, by which a decoder finds its way again after damage. They are numbered from 0 to 7, over and over.
      const restart = nextMarker(bytes, data.end);
      if (bytes[restart + 1] !== 0xd0 + ((unit / interval - 1) & 7)) return false;
      data.start(restart + 2);
    }
    for (const { component, first, others } of parts) {
      for (let left = alone ? 1 : component.inUnit; left > 0; left--) {
        if (start === 0) data.take(again ? 1 : data.symbol(first));
        if (end === 0) continue;
        if (again) empty = refine(data, others, start, end, component.known!, unit, empty);
        else if (empty > 0) empty--;
        else empty = readValues(data, others, Math.max(1, start), end, component.known, unit);
      }
    }
    if (data.ranOut) return false;
  }
  for (const { component } of parts) component.untold.fill(bits & 15, start, end + 1);
  return true;
}

/** Reads the values of a block that no scan has told anything of. Returns how many blocks after it have none. */
function readValues(data: Bits, codes: Uint16Array, start: number, end: number, known: Uint32Array | null, block: number): number {
  for (let at = start; at <= end; at++) {
    const symbol = data.symbol(codes);
    const zeros = symbol >> 4;
    const size = symbol & 15;
    if (size === 0 && zeros < 15) return (1 << zeros) - 1 + data.take(zeros);
    at += zeros;
    data.take(size);
    if (known && size > 0) known[block * 2 + (at >> 5)]! |= 1 << (at & 31);
  }
  return 0;
}

/** Reads one more bit of the values that are known, and which others are not zero after all. Returns how many blocks after it have only the former. */
function refine(data: Bits, codes: Uint16Array, start: number, end: number, known: Uint32Array, block: number, empty: number): number {
  let at = start;
  while (at <= end && empty === 0) {
    const symbol = data.symbol(codes);
    let zeros = symbol >> 4;
    const size = symbol & 15;
    if (size === 0 && zeros < 15) {
      empty = (1 << zeros) + data.take(zeros);
      break;
    }
    data.take(size);
    // Past that many zeros. The known values on the way are not counted, and have their bit here.
    for (; at <= end; at++) {
      if (known[block * 2 + (at >> 5)]! & (1 << (at & 31))) data.take(1);
      else if (zeros-- === 0) break;
    }
    if (size > 0) known[block * 2 + (at >> 5)]! |= 1 << (at & 31);
    at++;
  }
  if (empty === 0) return 0;
  for (; at <= end; at++) if (known[block * 2 + (at >> 5)]! & (1 << (at & 31))) data.take(1);
  return empty - 1;
}

/** Where the next marker is. In picture data a zero after a byte of 0xff says that it is none. */
function nextMarker(bytes: Uint8Array, at: number): number {
  while (at < bytes.length && !(bytes[at] === 0xff && bytes[at + 1] !== 0 && bytes[at + 1] !== 0xff)) at++;
  return at;
}

/** Hands out picture data bit by bit. Where that ends, at a marker or with the file, it goes on with zeros. */
class Bits {
  /** What is read next. It is up to three bytes ahead of the bits taken. */
  at = 0;
  private held = 0;
  private count = 0;
  /** How many of the bits held are such zeros. */
  private added = 0;

  constructor(private readonly bytes: Uint8Array) {}

  start(at: number): void {
    this.at = at;
    this.held = this.count = this.added = 0;
  }

  /** Whether any bit was taken that is not in the file, or a code met that means nothing. */
  get ranOut(): boolean {
    return this.added > this.count;
  }

  /** Where the bytes end that bits were taken from, or a byte or two later. */
  get end(): number {
    return this.at - ((this.count - this.added) >> 3);
  }

  take(length: number): number {
    if (this.count < length) this.fill();
    this.count -= length;
    return (this.held >>> this.count) & ((1 << length) - 1);
  }

  symbol(codes: Uint16Array): number {
    if (this.count < 16) this.fill();
    const found = codes[(this.held >>> (this.count - 16)) & 0xffff]!;
    if (found === 0) this.added = Infinity;
    this.count -= found >> 8;
    return found & 255;
  }

  private fill(): void {
    while (this.count <= 16) {
      const byte = this.at < this.bytes.length ? this.bytes[this.at]! : 0xff;
      this.count += 8;
      if (byte === 0xff && this.bytes[this.at + 1] !== 0) {
        this.held <<= 8;
        this.added += 8;
      } else {
        this.held = (this.held << 8) | byte;
        this.at += byte === 0xff ? 2 : 1;
      }
    }
  }
}
