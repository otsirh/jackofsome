/**
 * What can be told about a HEIC file from its bytes alone. HEIC is a tree of boxes:
 * four bytes of size, four letters of type, then the content, which may be more boxes.
 */

interface Box {
  type: string;
  /** Where the content starts and ends. */
  from: number;
  to: number;
}

const letters = (view: DataView, at: number) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));

function* boxes(view: DataView, from: number, to: number): Generator<Box> {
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
function child(view: DataView, parent: Box | undefined, type: string, skip = 0): Box | undefined {
  if (!parent) return undefined;
  for (const box of boxes(view, parent.from + skip, parent.to)) if (box.type === type) return box;
  return undefined;
}

/** Pictures stored as HEVC, which only Safari shows. */
const HEVC_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs'];
/** Any picture in this kind of file; AVIF says so too, and browsers show that themselves. */
const ANY_BRANDS = ['mif1', 'msf1'];
const AVIF_BRANDS = ['avif', 'avis'];

/**
 * Whether a file that starts with these bytes is a HEIC image. The content is asked,
 * because many systems report no type at all for such files.
 */
export function isHeic(head: Uint8Array): boolean {
  if (head.length < 12) return false;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  if (letters(view, 4) !== 'ftyp') return false;
  const end = Math.min(head.length, view.getUint32(0));
  const brands = [letters(view, 8)];
  // Four bytes of version stand between the main brand and the others.
  for (let at = 16; at + 4 <= end; at += 4) brands.push(letters(view, at));
  const has = (list: string[]) => brands.some((brand) => list.includes(brand));
  return has(HEVC_BRANDS) || (has(ANY_BRANDS) && !has(AVIF_BRANDS));
}

/**
 * The colours a HEIC file is in. iPhone photos are in Display P3, which reaches further than
 * sRGB: read as sRGB, as libheif hands them over, they come out duller than they are.
 */
export function heicColorSpace(bytes: Uint8Array): PredefinedColorSpace {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const meta = child(view, { type: '', from: 0, to: bytes.length }, 'meta');
  const properties = child(view, child(view, meta, 'iprp', 4), 'ipco');
  if (!properties) return 'srgb';
  for (const box of boxes(view, properties.from, properties.to)) {
    if (box.type !== 'colr' || box.to - box.from < 6) continue;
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
