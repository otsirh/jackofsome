import { breathe, crc32, inParts, wholeBlob } from '@jackofsome/kit';
import { onePiece } from './jpeg.ts';
import type { Size } from './scale.ts';
import { letters } from './sniff.ts';

/** How many numbers a pixel is made of, by the kind of the picture: gray, in color, with a list of its colors, and the first two again with how solid a pixel is. */
const NUMBERS = new Map([[0, 1], [2, 3], [3, 1], [4, 2], [6, 4]]);
/** What a picture needs, in this order: its size and kind, the list of its colors, what of them can be seen through, its pixels, the end. */
const NEEDED = ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'];
const BARE = /^IHDR( PLTE)?( tRNS)?( IDAT)+ IEND$/;

interface Chunk {
  type: string;
  /** All of it, and what it holds. */
  whole: Uint8Array<ArrayBuffer>;
  content: Uint8Array<ArrayBuffer>;
}

/** Says that the colors are sRGB. A browser takes them for that anyway, and another program perhaps for the colors of its screen. */
const SRGB = Uint8Array.of(0, 0, 0, 1, 0x73, 0x52, 0x47, 0x42, 0, 0xae, 0xce, 0x1c, 0xe9);

/** A PNG is a row of chunks: four bytes of length, four letters of type, the content and a check sum. What stands behind the last one is none of them. */
function* chunks(bytes: Uint8Array<ArrayBuffer>): Generator<Chunk> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8, type = ''; type !== 'IEND' && at + 12 <= bytes.length;) {
    const end = at + 12 + view.getUint32(at);
    if (end > bytes.length) return;
    type = letters(view, at + 4);
    yield { type, whole: bytes.subarray(at, end), content: bytes.subarray(at + 8, end - 4) };
    at = end;
  }
}

/** What the first chunk says of the picture. */
function kindOf(head: Uint8Array) {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const [bits, kind, packing, filter, interlace] = head.subarray(8);
  return { width: view.getUint32(0), height: view.getUint32(4), bits: bits!, kind: kind!, isPlain: packing === 0 && filter === 0 && interlace === 0 };
}

/**
 * The PNG with its picture and nothing else, but that its colors are sRGB. Null if it is of a rare kind: with more shades than a screen has, or stored in several goes.
 *
 * What is left out may say who made the picture, when and with what, or be the picture as it was before somebody cut it:
 * there are programs that write the new file over the old one, and leave the rest of that behind the end.
 */
export function barePng(bytes: Uint8Array<ArrayBuffer>): Uint8Array | null {
  const all = [...chunks(bytes)];
  if (all[0]?.type !== 'IHDR' || all[0].content.length !== 13) return null;
  const { bits, kind, isPlain } = kindOf(all[0].content);
  if (!NUMBERS.has(kind) || bits > 8 || !isPlain) return null;
  // To a picture that does without a list of its colors, the list is only a hint.
  const kept = all.filter(({ type }) => NEEDED.includes(type) && (type !== 'PLTE' || kind === 3));
  // A capital letter in front says that nobody can do without the chunk, and this one is not known here.
  if (all.some(({ type }) => /^[A-Z]/.test(type) && !NEEDED.includes(type)) || !BARE.test(kept.map(({ type }) => type).join(' '))) return null;
  // No program looks into the last one.
  if (kept.at(-1)!.content.length > 0) return null;
  const [head, ...rest] = kept.map(({ whole }) => whole);
  // Never the file itself, even if it is as long: then what is left out of it takes as many bytes as what it now says.
  return onePiece([bytes.subarray(0, 8), head!, SRGB, ...rest], new Uint8Array());
}

/**
 * Whether all that is in a bare PNG can be seen: it has as many rows as it says, and not one more, and where a pixel is not
 * there at all, it does not have a color of its own. Programs that rub something out may do no more than to make it see-through.
 */
export async function isSeenInPng(bare: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const all = [...chunks(bare)];
  const { width, height, bits, kind } = kindOf(all[0]!.content);
  const numbers = NUMBERS.get(kind)!;
  const list = all.find(({ type }) => type === 'PLTE')?.content.length ?? 0;
  const solid = all.find(({ type }) => type === 'tRNS')?.content;
  if (list > 3 * 2 ** bits) return false;
  // For each color in the list one number says how solid it is, and without a list a single color is named that is not there.
  if (solid && kind === 3 && (solid.length > list / 3 || solid.filter((value) => value === 0).length > 1)) return false;
  if (solid && kind !== 3 && (kind >= 4 || solid.length !== 2 * numbers)) return false;

  // In front of each row a byte says how it is stored.
  const length = 1 + Math.ceil((width * numbers * bits) / 8);
  let [row, before] = [new Uint8Array(length), new Uint8Array(length)];
  let [filled, rows] = [0, 0];
  /** The color of the pixels that are not there. */
  let unseen: number | undefined;
  const packed = all.flatMap(({ type, content }) => (type === 'IDAT' ? [content] : []));
  const unpacked = inParts(...packed).pipeThrough(new DecompressionStream('deflate')).getReader();
  for (;;) {
    // An error says that the packed pixels end too soon, or that something else stands behind them.
    const next = await unpacked.read().catch(() => null);
    if (!next) return false;
    const { done, value } = next;
    if (done) return rows === height && filled === 0;
    await breathe();
    for (let from = 0; from < value.length;) {
      const part = value.subarray(from, from + length - filled);
      row.set(part, filled);
      from += part.length;
      filled += part.length;
      if (filled < length) break;
      // There are five ways to store a row. At any other a browser stops, and shows nothing of what follows.
      if (++rows > height || row[0]! > 4) return false;
      if (kind >= 4) {
        unfilter(row, before, numbers);
        for (let at = numbers; at < length; at += numbers) {
          if (row[at] !== 0) continue;
          const color = numbers === 2 ? row[at - 1]! : (row[at - 3]! << 16) | (row[at - 2]! << 8) | row[at - 1]!;
          unseen ??= color;
          if (color !== unseen) return false;
        }
      }
      [row, before, filled] = [before, row, 0];
    }
  }
}

/** Puts the bytes of a row back in place of how far each is from a guess. The row above has been through this already. */
function unfilter(row: Uint8Array, above: Uint8Array, step: number): void {
  const way = row[0]!;
  if (way === 0) return;
  for (let at = 1; at < row.length; at++) {
    const isFirst = at <= step;
    row[at]! += guess(way, isFirst ? 0 : row[at - step]!, above[at]!, isFirst ? 0 : above[at - step]!);
  }
}

/**
 * Rows of a picture or of numbers pack better if of each byte only the distance from a guess is stored. This is what a
 * byte may be, going by the ones that are known: to the left of it, above it, and above the one to the left (PNG, 9.2).
 */
export function guess(kind: number, left: number, above: number, corner: number): number {
  if (kind === 0) return 0;
  if (kind === 1) return left;
  if (kind === 2) return above;
  if (kind === 3) return (left + above) >> 1;
  // Whichever of the three is the nearest to where they lead, if the rows go on as evenly as that.
  const byLeft = Math.abs(above - corner);
  const byAbove = Math.abs(left - corner);
  const byCorner = Math.abs(left + above - 2 * corner);
  return byLeft <= byAbove && byLeft <= byCorner ? left : byAbove <= byCorner ? above : corner;
}

/** What goes into a PNG, with its rows packed already. */
export interface Packed {
  /** How many bits each number has, and what the numbers are, as in `NUMBERS`. */
  bits: number;
  kind: number;
  /** The colors, if the numbers are places in a list, and how solid each of the first ones is. All the others are solid. */
  list: Uint8Array<ArrayBuffer>;
  solid: Uint8Array<ArrayBuffer>;
  rows: Uint8Array<ArrayBuffer>[];
}

/** The PNG around it, which says nothing but what the picture needs. */
export async function framePng({ width, height }: Size, { bits, kind, list, solid, rows }: Packed): Promise<Blob> {
  return wholeBlob([
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    ...await chunk('IHDR', [four(width), four(height), Uint8Array.of(bits, kind, 0, 0, 0)]),
    SRGB,
    ...(list.length ? await chunk('PLTE', [list]) : []),
    ...(solid.length ? await chunk('tRNS', [solid]) : []),
    ...await chunk('IDAT', rows),
    ...await chunk('IEND', []),
  ], 'image/png');
}

async function chunk(type: string, content: Uint8Array<ArrayBuffer>[]): Promise<Uint8Array<ArrayBuffer>[]> {
  const name = new TextEncoder().encode(type);
  let sum = crc32(name);
  for (const part of content) {
    sum = crc32(part, sum);
    await breathe();
  }
  return [four(content.reduce((length, part) => length + part.length, 0)), name, ...content, four(sum)];
}

/** A number in four bytes. */
function four(value: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);
  return bytes;
}
