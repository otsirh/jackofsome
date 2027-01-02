/**
 * What can be told about a picture file from its bytes alone. HEIC, AVIF and films are a tree of boxes:
 * four bytes of size, four letters of type, then the content, which may be more boxes.
 */

interface Box {
  type: string;
  /** Where the content starts and ends. */
  from: number;
  to: number;
}

export const letters = (view: DataView, at: number) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));

export function* boxes(view: DataView, from: number, to: number): Generator<Box> {
  for (let at = from; at + 8 <= to;) {
    let size = view.getUint32(at);
    let header = 8;
    if (size === 1 && at + 16 <= to) {
      size = Number(view.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) {
      size = to - at; // The last box may leave its size out.
    }
    if (size < header || at + size > to) return;
    yield { type: letters(view, at + 4), from: at + header, to: at + size };
    at += size;
  }
}

/** `skip` is for boxes that start with a version number before their children. */
export function child(view: DataView, parent: Box | undefined, type: string, skip = 0): Box | undefined {
  if (!parent) return undefined;
  for (const box of boxes(view, parent.from + skip, parent.to)) if (box.type === type) return box;
  return undefined;
}

/** Pictures stored as HEVC, which only Safari shows. */
const HEVC_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs'];
/** Any picture in this kind of file; AVIF says so too, and browsers show that themselves. */
const ANY_BRANDS = ['mif1', 'msf1'];
const AVIF_BRANDS = ['avif', 'avis'];

/** Which kinds of file a file that starts with these bytes says it is. None if it is not made of boxes. */
function brandsOf(head: Uint8Array): string[] {
  if (head.length < 12) return [];
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  if (letters(view, 4) !== 'ftyp') return [];
  const end = Math.min(head.length, view.getUint32(0));
  const brands = [letters(view, 8)];
  // Four bytes of version stand between the main brand and the others.
  for (let at = 16; at + 4 <= end; at += 4) brands.push(letters(view, at));
  return brands;
}

/**
 * Whether a file that starts with these bytes is a HEIC image. The content is asked,
 * because many systems report no type at all for such files.
 */
export function isHeic(head: Uint8Array): boolean {
  const brands = brandsOf(head);
  const has = (list: string[]) => brands.some((brand) => list.includes(brand));
  return has(HEVC_BRANDS) || (has(ANY_BRANDS) && !has(AVIF_BRANDS));
}

export const isAvif = (head: Uint8Array) => brandsOf(head).some((brand) => AVIF_BRANDS.includes(brand));

/** The names by which a layer says that it holds how see-through the picture is, in HEIC and in AVIF. */
const SEE_THROUGH = ['urn:mpeg:hevc:2015:auxid:1\0', 'urn:mpeg:mpegB:cicp:systems:auxiliary:alpha\0'];

/**
 * How long a HEIC or AVIF file has to be for its main picture to be in it, and for everything in it. The picture may be
 * put together from tiles, as in every iPhone photo, and a see-through one has a layer more: without any of them
 * a browser shows none of it or a hole. What else there may be, a small copy, a second picture, a layer for bright
 * screens, none of them asks for. Null for a file of another kind.
 * Only so many of the bytes are taken to be `written`. Infinite if they end before the file tells.
 */
export function heifLengths(bytes: Uint8Array, written: number): { picture: number; all: number } | null {
  if (!brandsOf(bytes).some((brand) => [...HEVC_BRANDS, ...ANY_BRANDS, ...AVIF_BRANDS].includes(brand))) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const file: Box = { type: '', from: 0, to: written };
  const untold = { picture: Infinity, all: Infinity };
  const meta = child(view, file, 'meta');
  // A file of moving pictures alone has another box in its place.
  if (!meta) return child(view, file, 'moov') ? null : untold;

  let at = 0;
  /** The next number, in as many bytes as this. */
  const read = (size: number) => {
    let value = 0;
    for (; size > 0; size--) value = value * 256 + (bytes[at++] ?? 0);
    return value;
  };
  /** Goes to a box, past its version, and returns that. */
  const open = (box: Box) => {
    at = box.from;
    return read(4) >>> 24;
  };

  const [main, references, places] = ['pitm', 'iref', 'iloc'].map((type) => child(view, meta, type, 4));
  if (!main || !places) return null;
  const parts = new Set([read(open(main) === 0 ? 2 : 4)]);
  if (references) {
    const size = open(references) === 0 ? 2 : 4;
    const links = [...boxes(view, at, references.to)].map(({ type, from }) => {
      at = from;
      return { type, by: read(size), to: Array.from({ length: read(2) }, () => read(size)) };
    });
    const properties = child(view, child(view, meta, 'iprp', 4), 'ipco');
    const seeThrough = properties !== undefined && [...boxes(view, properties.from, properties.to)].some(
      ({ type, from, to }) => type === 'auxC' && SEE_THROUGH.includes(new TextDecoder().decode(bytes.subarray(from + 4, to))),
    );
    // This goes on over those that are added on the way: a layer may be made of tiles too.
    for (const part of parts) {
      for (const { type, by, to } of links) {
        if (type === 'dimg' && by === part) for (const tile of to) parts.add(tile);
        if (type === 'auxl' && seeThrough && to.includes(part)) parts.add(by);
      }
    }
  }

  const lengths = { picture: 0, all: 0 };
  const version = open(places);
  const sizes = [read(1), read(1)].flatMap((two) => [two >> 4, two & 15]);
  for (let left = read(version < 2 ? 2 : 4); left > 0 && at < places.to; left--) {
    const item = read(version < 2 ? 2 : 4);
    // How its place is meant: in the file, or for a few small items among these descriptions, which come long before the end anyway.
    read(version > 0 ? 4 : 2);
    const base = read(sizes[2]!);
    for (let pieces = read(2); pieces > 0 && at < places.to; pieces--) {
      if (version > 0) read(sizes[3]!);
      const start = base + read(sizes[0]!);
      const length = read(sizes[1]!);
      // Without a length it goes on to the end of the file.
      const end = length > 0 ? start + length : bytes.length;
      lengths.all = Math.max(lengths.all, end);
      if (parts.has(item)) lengths.picture = Math.max(lengths.picture, end);
    }
  }
  // The list may be as empty as what comes after it.
  return lengths.picture > 0 ? lengths : untold;
}

/**
 * Whether there is more than one frame of the picture to see, so that it moves. The frames are counted, because neither
 * the format nor what a file calls itself tells: many a GIF has a single one, and so can a HEIC or an AVIF that says it
 * is a film. An AVIF that does not say so may move in Safari all the same.
 */
export function isAnimated(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = letters(view, 0);
  if (start === '\x89PNG') return framesOfPng(view) > 1;
  if (start === 'GIF8') return framesOfGif(bytes) > 1;
  if (start === 'RIFF' && letters(view, 8) === 'WEBP') return framesOfWebp(view) > 1;
  return framesOfFilm(view) > 1;
}

/** Browsers show as many frames of a PNG as it announces in front of its picture, and no more than there are. */
function framesOfPng(view: DataView): number {
  let [announced, there] = [0, 0];
  // The content of a chunk stands after its length and its type, and before a check sum: four bytes each.
  for (let at = 8; at + 12 <= view.byteLength; at += 12 + view.getUint32(at)) {
    const type = letters(view, at + 4);
    if (type === 'acTL') announced = view.getUint32(at + 8);
    if (type === 'fcTL') there++;
    if (type === 'IDAT' && announced === 0) break;
  }
  return Math.min(announced, there);
}

/** A GIF is a row of frames and remarks. Browsers stop at anything else. */
function framesOfGif(bytes: Uint8Array): number {
  let frames = 0;
  for (let at = 13 + gifColors(bytes[10]!); ;) {
    if (bytes[at] === 0x21) {
      at = afterGifPieces(bytes, at + 2);
    } else if (bytes[at] === 0x2c) {
      at = afterGifPieces(bytes, at + 11 + gifColors(bytes[at + 9]!));
      frames++;
    } else {
      return frames;
    }
  }
}

/** How many bytes the colours of a GIF take, or those of one of its frames. The flags in front of them tell. */
export const gifColors = (flags: number) => (flags & 0x80 ? 3 * (2 << (flags & 7)) : 0);

/**
 * The pixels of a frame, or what a remark says, are in pieces of up to 255 bytes, each after a byte of length.
 * A length of zero closes them, and this is the place after it.
 */
export function afterGifPieces(bytes: Uint8Array, at: number): number {
  while (bytes[at]) at += bytes[at]! + 1;
  return at + 1;
}

/** A WebP that moves has a flag for it too. Where that and the frames disagree no browser opens the file, so the frames are enough. */
function framesOfWebp(view: DataView): number {
  let frames = 0;
  for (let at = 12; at + 8 <= view.byteLength;) {
    if (letters(view, at) === 'ANMF') frames++;
    const size = view.getUint32(at + 4, true);
    at += 8 + size + (size & 1);
  }
  return frames;
}

/**
 * The film stands beside the picture of a HEIC or an AVIF, or is all there is.
 * One that is see-through has a second track for that, with as many frames again.
 */
function framesOfFilm(view: DataView): number {
  const film = child(view, { type: '', from: 0, to: view.byteLength }, 'moov');
  let frames = 0;
  for (const track of film ? boxes(view, film.from, film.to) : []) {
    const sizes = ['mdia', 'minf', 'stbl', 'stsz'].reduce<Box | undefined>((box, type) => child(view, box, type), track);
    // How many frames there are comes after a version and the size of a frame, which is there if all have the same.
    if (sizes && sizes.from + 12 <= sizes.to) frames = Math.max(frames, view.getUint32(sizes.from + 8));
  }
  return frames;
}

/**
 * Whether a picture has already lost something to take up less room, as nearly every photo has. Null if its file does
 * not tell. Of a picture that moves, the first frame counts, because that is the one that is opened.
 */
export function isLossy(bytes: Uint8Array): boolean | null {
  if (bytes.length < 16) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = letters(view, 0);
  if (start === '\x89PNG' || start === 'GIF8' || start.startsWith('BM')) return false;
  if (start.startsWith('\xff\xd8') || isHeic(bytes)) return true;
  if (start === 'RIFF' && letters(view, 8) === 'WEBP') return isLossyWebp(view);
  // An AVIF does not say so. But if it has fewer colours than pixels, it has lost the others. A gray one never had any.
  const flags = propertiesOf(view).filter(({ type, from, to }) => type === 'av1C' && from + 2 < to).map(({ from }) => view.getUint8(from + 2));
  const colored = flags.filter((flag) => !(flag & 0x10));
  return colored.length > 0 && colored.every((flag) => flag & 0x0c) ? true : null;
}

/** A WebP has two ways to pack a picture, and only one of them loses anything. */
function isLossyWebp(view: DataView): boolean | null {
  for (let at = 12; at + 8 <= view.byteLength;) {
    const type = letters(view, at);
    if (type === 'VP8 ') return true;
    if (type === 'VP8L') return false;
    const size = view.getUint32(at + 4, true);
    // The picture of a frame is inside of it, after its place and its time.
    at += type === 'ANMF' ? 24 : 8 + size + (size & 1);
  }
  return null;
}

/** What a HEIC or an AVIF says of the pictures in it. Which of them each thing is about stands elsewhere. */
function propertiesOf(view: DataView): Box[] {
  const meta = child(view, { type: '', from: 0, to: view.byteLength }, 'meta');
  const properties = child(view, child(view, meta, 'iprp', 4), 'ipco');
  return properties ? [...boxes(view, properties.from, properties.to)] : [];
}

/**
 * What a HEIC says of the colours of its main picture, or else of those of the tiles that this is put together from. Any other
 * picture in the file can have its own: in a photo from a phone, the one for bright screens often says that it is for HDR.
 * Where the file does not tell which picture it speaks of, all of it counts.
 */
function colorsOf(view: DataView): Box[] {
  let at = 0;
  const read = (size: number) => {
    let value = 0;
    for (; size > 0; size--) value = value * 256 + (at < view.byteLength ? view.getUint8(at++) : 0);
    return value;
  };
  /** Goes to a box. Returns its version and its flags. */
  const open = (box: Box) => {
    at = box.from;
    return [read(1), read(3)] as const;
  };

  const meta = child(view, { type: '', from: 0, to: view.byteLength }, 'meta');
  const properties = propertiesOf(view);
  const colors = new Map<number, Box[]>();
  const list = child(view, meta, 'iprp', 4);
  for (const box of list ? boxes(view, list.from, list.to) : []) {
    if (box.type !== 'ipma') continue;
    const [version, flags] = open(box);
    for (let left = read(4); left > 0 && at < box.to; left--) {
      const item = read(version === 0 ? 2 : 4);
      // Each is a place in the list of all properties, counted from 1, behind a bit that says whether one has to know it.
      const places = Array.from({ length: read(1) }, () => (flags & 1 ? read(2) & 0x7fff : read(1) & 0x7f));
      colors.set(item, places.flatMap((place) => properties[place - 1] ?? []).filter(isColor));
    }
  }
  const main = child(view, meta, 'pitm', 4);
  const item = main && (open(main)[0] === 0 ? read(2) : read(4));
  const own = item === undefined ? undefined : colors.get(item);
  if (!own) return properties.filter(isColor);
  if (own.length > 0) return own;
  const links = child(view, meta, 'iref', 4);
  if (links) {
    const size = open(links)[0] === 0 ? 2 : 4;
    for (const { type, from } of boxes(view, at, links.to)) {
      at = from;
      // The number of tiles stands between the picture and the first of them.
      const first = type === 'dimg' && read(size) === item && read(2) > 0 ? colors.get(read(size)) : undefined;
      if (first?.length) return first;
    }
  }
  // A program may have put the profile of the photo at another picture. Numbers there are those of the one for bright screens.
  return properties.filter((box) => isColor(box) && letters(view, box.from) !== 'nclx');
}

const isColor = ({ type, from, to }: Box) => type === 'colr' && to - from >= 6;

/** What the numbers in a photo stand for, where no browser can be told. */
export interface Signal {
  /** Whose red, green and blue they are. */
  primaries: 'bt2020' | 'display-p3' | 'srgb';
  /** How they tell light. By `pq` and `hlg` a camera writes what is brighter than white too, for HDR. */
  curve: 'pq' | 'hlg' | 'bt709' | 'srgb';
}

/** The curves by the numbers that video standards give them. */
const CURVES: Record<number, Signal['curve']> = { 1: 'bt709', 6: 'bt709', 13: 'srgb', 14: 'bt709', 15: 'bt709', 16: 'pq', 18: 'hlg' };

/**
 * What a HEIC is written in, if it is for HDR or in the far colours of BT.2020. Null for any other: see `heicColorSpace`.
 * Cameras say it in numbers. A profile that stands beside them counts more, as it does for Apple's programs.
 */
export function heicSignal(bytes: Uint8Array): Signal | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const said = colorsOf(view);
  const [numbers] = said;
  if (!numbers || numbers.to - numbers.from < 8 || said.some(({ from }) => letters(view, from) !== 'nclx')) return null;
  const [primaries, curve] = [view.getUint16(numbers.from + 4), CURVES[view.getUint16(numbers.from + 6)]];
  if (isHdr(curve)) return { primaries: primaries === 1 ? 'srgb' : primaries === 12 ? 'display-p3' : 'bt2020', curve };
  return primaries === 9 && curve ? { primaries: 'bt2020', curve } : null;
}

export const isHdr = (curve: Signal['curve'] | undefined) => curve === 'pq' || curve === 'hlg';

/**
 * The colours a HEIC file is in. iPhone photos are in Display P3, which reaches further than
 * sRGB: read as sRGB, as libheif hands them over, they come out duller than they are.
 */
export function heicColorSpace(bytes: Uint8Array): PredefinedColorSpace {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (const box of colorsOf(view)) {
    const kind = letters(view, box.from);
    // 12 is the number video standards give to the P3 primaries.
    if (kind === 'nclx' && view.getUint16(box.from + 4) === 12) return 'display-p3';
    if (kind === 'prof' || kind === 'rICC') {
      const profile = new DataView(bytes.buffer, bytes.byteOffset + box.from + 4, box.to - box.from - 4);
      if (isDisplayP3(profile)) return 'display-p3';
    }
  }
  return 'srgb';
}

/** Where pure red and pure green fall in Display P3, the way an ICC profile states them. */
const P3_RED = [0.5151, 0.2412, -0.0011];
const P3_GREEN = [0.292, 0.6922, 0.0419];

function isDisplayP3(profile: DataView): boolean {
  const colorant = (tag: string): number[] | null => {
    if (profile.byteLength < 132) return null;
    const count = profile.getUint32(128);
    for (let entry = 132; entry + 12 <= profile.byteLength && entry < 132 + count * 12; entry += 12) {
      if (letters(profile, entry) !== tag) continue;
      const at = profile.getUint32(entry + 4);
      if (at + 20 > profile.byteLength) return null;
      // Three numbers with sixteen bits after the point follow eight bytes of heading.
      return [0, 4, 8].map((offset) => profile.getInt32(at + 8 + offset) / 65536);
    }
    return null;
  };
  const near = (found: number[] | null, expected: number[]) => found?.every((value, index) => Math.abs(value - expected[index]!) < 0.01) ?? false;
  return near(colorant('rXYZ'), P3_RED) && near(colorant('gXYZ'), P3_GREEN);
}
