import { decodePDFRawStream, PDFArray, PDFBool, PDFDict, PDFName, PDFNumber, PDFRawStream, type PDFObject } from '@cantoo/pdf-lib';
import { breaths } from '@jackofsome/kit';
import { around, cut, type Point, type Shape } from './geometry.ts';

const name = PDFName.of;
const [FILTER, SETTINGS, FLATE] = [name('Filter'), name('DecodeParms'), name('FlateDecode')];

/**
 * Puts something else in the place of all of a picture that none of these shapes shows: the nearest that one does show. So
 * nothing is left of it, and no line appears where a reader mixes the pixels at the edge of a page with those beyond it.
 *
 * The shapes are in the measures that a picture has where it is drawn: 1 wide and 1 high, with the first row at the top. What
 * they show stays as it is to the last bit, and the picture stays as large as it was. So nothing moves, wherever it is drawn.
 *
 * False if this kind of picture cannot be taken apart here. Then it is what it was.
 */
export async function blank(picture: PDFRawStream, shapes: Shape[], signal?: AbortSignal): Promise<boolean> {
  const { dict, contents } = picture;
  const layout = layoutOf(dict);
  if (!layout) return false;
  const filters = listOf(dict.lookup(FILTER));
  const ways = [
    // A picture as high as ten pages takes 100 MB and more. The browser unpacks it part by part, and there is never more of it than that.
    ...(filters.length === 1 && filters[0] === FLATE ? [() => inParts(contents).pipeThrough(new DecompressionStream('deflate'))] : []),
    // There are other ways to pack, and the browser turns down what no reader minds, such as a line break after the end.
    () => inParts(decodePDFRawStream(picture).decode()),
  ];
  for (const unpacked of ways) {
    try {
      const packed = unpacked().pipeThrough(blanking(layout, shapes, signal)).pipeThrough(new CompressionStream('deflate'));
      picture.updateContents(new Uint8Array(await new Response(packed).arrayBuffer()));
    } catch {
      signal?.throwIfAborted();
      continue;
    }
    dict.set(FILTER, FLATE);
    dict.set(SETTINGS, dict.context.obj({ Predictor: 15, Colors: layout.parts, BitsPerComponent: layout.bits, Columns: layout.width }));
    return true;
  }
  return false;
}

/** So many bytes go in at a time. What Safari gets in one piece, it also hands over in one, and a white picture is a thousand times as large as what is stored of it. */
const PART = 16_384;

function inParts(bytes: Uint8Array): ReadableStream<Uint8Array<ArrayBuffer>> {
  let at = 0;
  return new ReadableStream({
    pull(out) {
      if (at >= bytes.length) return out.close();
      out.enqueue(bytes.slice(at, at += PART));
    },
  });
}

/** How the samples of a picture are written, a row after another. Each row starts with a new byte. */
interface Layout {
  width: number;
  height: number;
  /** How many samples there are for a pixel, and how many bits for each of them. */
  parts: number;
  bits: number;
  /** How many bytes there are in a row. */
  length: number;
  /**
   * What is stored of a byte: all of it, how much more it is than the same one of the pixel to its left, or how much more
   * than a guess. There are five kinds of guesses, and a byte in front of each row says which of them it has.
   */
  stored: 'all' | 'more than left' | 'more than guessed';
}

/** No browser has room for a picture with more bytes than this. A damaged file may ask for any number of rows. */
const MOST = 2 ** 31;

/** Undefined if there is no telling, or if it is written in a way that is too rare to be worth the code. */
function layoutOf(dict: PDFDict): Layout | undefined {
  const isStencil = dict.lookup(name('ImageMask')) === PDFBool.True;
  const [width, height] = [numberIn(dict, 'Width'), numberIn(dict, 'Height')];
  const parts = isStencil ? 1 : partsOf(dict.lookup(name('ColorSpace')));
  const bits = isStencil ? 1 : numberIn(dict, 'BitsPerComponent');
  if (![width, height, parts].every((count) => Number.isInteger(count) && count > 0) || ![1, 2, 4, 8, 16].includes(bits)) return undefined;
  const length = Math.ceil((width * parts * bits) / 8);
  // The samples may also be in another file, and not in this one.
  if (length * height > MOST || dict.has(name('F'))) return undefined;

  const layout = { width, height, parts, bits, length };
  const settings = listOf(dict.lookup(SETTINGS));
  const last = settings.pop();
  const kind = numberIn(last, 'Predictor', 1);
  if (settings.some((one) => numberIn(one, 'Predictor', 1) !== 1)) return undefined;
  if (kind === 1) return { ...layout, stored: 'all' };
  if (numberIn(last, 'Colors', 1) !== parts || numberIn(last, 'BitsPerComponent', 8) !== bits || numberIn(last, 'Columns', 1) !== width) return undefined;
  if (kind === 2) return bits === 8 ? { ...layout, stored: 'more than left' } : undefined;
  return kind >= 10 && kind <= 15 ? { ...layout, stored: 'more than guessed' } : undefined;
}

const PARTS = new Map(Object.entries({
  DeviceGray: 1, CalGray: 1, Indexed: 1, Separation: 1, DeviceRGB: 3, CalRGB: 3, Lab: 3, DeviceCMYK: 4,
}).map(([space, parts]) => [name(space), parts]));

/** How many numbers make a color in this space. */
function partsOf(space: PDFObject | undefined): number {
  const [kind, more] = listOf(space);
  if (kind === name('ICCBased') && more instanceof PDFRawStream) return numberIn(more.dict, 'N');
  if (kind === name('DeviceN') && more instanceof PDFArray) return more.size();
  return PARTS.get(kind as PDFName) ?? NaN;
}

const listOf = (object: PDFObject | undefined): (PDFObject | undefined)[] =>
  (object instanceof PDFArray ? object.asArray().map((_, index) => object.lookup(index)) : object ? [object] : []);

function numberIn(dict: PDFObject | undefined, key: string, otherwise = NaN): number {
  const value = dict instanceof PDFDict ? dict.lookup(name(key)) : undefined;
  return value instanceof PDFNumber ? value.asNumber() : otherwise;
}

/** Some of the bytes in a row: from the first number up to the second, without that one. */
type Span = [from: number, to: number];

/** Corners have been through several sums. What reaches less than this into a pixel does not show it. */
const SLIVER = 0.001;

/** What can be seen of the rows of a picture. */
class Seen {
  /** After this row there is nothing more. */
  readonly last: number;
  /** In pixels, from the first row down, and where each begins and ends. */
  private readonly areas: { shape: Shape; top: number; bottom: number }[];
  /** So many bytes, and no fewer, hold whole pixels. */
  private unit = 1;

  constructor(private readonly layout: Layout, shapes: Shape[]) {
    const { width, height, parts, bits } = layout;
    while ((this.unit * 8) % (parts * bits) > 0) this.unit++;
    this.areas = shapes.flatMap((one) => {
      const shape = one.map(([x, y]): Point => [x * width, (1 - y) * height]);
      const [left, top, right, bottom] = around(shape);
      // A picture that ends where the page begins has nothing on it.
      return right - left > SLIVER && bottom - top > SLIVER ? [{ shape, top, bottom }] : [];
    });
    this.last = Math.min(height - 1, Math.ceil(Math.max(...this.areas.map(({ bottom }) => bottom)) - SLIVER));
  }

  /** Puts the nearest bytes that can be seen in the place of the others. False if there are none in this row. */
  keep(bytes: Uint8Array, row: number): boolean {
    const { unit } = this;
    const repeat = (from: number, to: number, source: number) => {
      for (let at = from; at < to; at++) bytes[at] = bytes[source + ((at - from) % unit)]!;
    };
    let end = 0;
    for (const [from, to] of this.spansIn(row)) {
      if (from > end) {
        const middle = end === 0 ? 0 : end + Math.ceil((from - end) / unit / 2) * unit;
        repeat(end, middle, end - unit);
        repeat(middle, from, from);
      }
      end = Math.max(end, to);
    }
    if (end > 0) repeat(end, bytes.length, end - unit);
    return end > 0;
  }

  /** With one more pixel all around: readers mix those at the edge with the next ones. */
  private spansIn(row: number): Span[] {
    const { unit, layout: { parts, bits, length } } = this;
    const unitsIn = (pixels: number) => (pixels * parts * bits) / 8 / unit;
    return this.areas.filter(({ top, bottom }) => row >= Math.floor(top + SLIVER) - 1 && row <= Math.ceil(bottom - SLIVER)).map(({ shape }): Span => {
      const [left, , right] = around(cut(cut(shape, ([, y]) => y - (row - 1)), ([, y]) => row + 2 - y));
      return [
        Math.max(0, Math.floor(unitsIn(Math.floor(left + SLIVER) - 1)) * unit),
        Math.min(length, Math.ceil(unitsIn(Math.ceil(right - SLIVER) + 1)) * unit),
      ];
    }).sort(([from], [other]) => from - other);
  }
}

/** The guess that a byte is like the one above it. To a row that is like the one before it there is nothing more, and thousands of them take up next to nothing. */
const ABOVE = 2;
/** So many rows go on at a time. One by one, that alone would take longer than all that is done to them. */
const MANY = 64;

/** Reads the rows of a picture as they come in, and writes them again, each with the kind of guess that it had. */
function blanking(layout: Layout, shapes: Shape[], signal?: AbortSignal): TransformStream<Uint8Array, Uint8Array<ArrayBuffer>> {
  type Out = TransformStreamDefaultController<Uint8Array<ArrayBuffer>>;
  const { height, parts, bits, length, stored } = layout;
  const seen = new Seen(layout, shapes);
  /** How far it is from a byte to the same one of the next pixel. Where several pixels share a byte, that is the next byte. */
  const step = Math.ceil((parts * bits) / 8);

  /** The row that is coming in, as it is stored, and how much of it is here. */
  const line = new Uint8Array(stored === 'more than guessed' ? 1 + length : length);
  let filled = 0;
  let row = 0;
  /** How many there were since the last one that was written, with nothing to be seen in them. */
  let hidden = 0;
  // This row and the one above it as they were, and the same two as they are written. In front of each is a pixel of zeros, for the first guess.
  let [now, above, next, written] = Array.from({ length: 4 }, () => new Uint8Array(step + length)) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];

  const block = new Uint8Array(MANY * (1 + length));
  let ready = 0;
  const send = (out: Out) => {
    if (ready > 0) out.enqueue(block.slice(0, ready * (1 + length)));
    ready = 0;
  };
  const same = new Uint8Array(block.length);
  for (let at = 0; at < same.length; at += 1 + length) same[at] = ABOVE;
  /** Writes the last row so many times more. */
  const repeat = (times: number, out: Out) => {
    send(out);
    for (let left = times; left > 0; left -= MANY) out.enqueue(same.subarray(0, Math.min(left, MANY) * (1 + length)));
  };

  const take = (out: Out) => {
    const kind = stored === 'more than guessed' ? line[0]! : stored === 'more than left' ? 1 : 0;
    if (kind > 4) throw new Error('There is no such guess');
    const more = line.subarray(line.length - length);
    for (let at = step; at < now.length; at++) now[at] = more[at - step]! + guess(kind, now[at - step]!, above[at]!, above[at - step]!);
    next.set(now);
    if (seen.keep(next.subarray(step), row)) {
      // Of the rows in between, the first half becomes like the one before them, and the rest like this one.
      const likeBefore = row === hidden ? 0 : Math.ceil(hidden / 2);
      if (hidden > 0) repeat(likeBefore, out);
      const packed = block.subarray(ready * (1 + length));
      packed[0] = kind;
      for (let at = step; at < next.length; at++) packed[1 + at - step] = next[at]! - guess(kind, next[at - step]!, written[at]!, written[at - step]!);
      ready++;
      if (hidden > likeBefore) repeat(hidden - likeBefore, out);
      if (ready === MANY) send(out);
      [next, written] = [written, next];
      hidden = 0;
    } else {
      hidden++;
    }
    [now, above] = [above, now];
    row++;
  };

  const finish = (out: Out) => {
    if (row <= seen.last) throw new Error('The picture ends too early');
    repeat(hidden + height - row, out);
  };
  const breathe = breaths();
  return new TransformStream({
    async transform(chunk, out) {
      for (let at = 0; at < chunk.length && row <= seen.last;) {
        const part = chunk.subarray(at, at + line.length - filled);
        line.set(part, filled);
        at += part.length;
        filled = (filled + part.length) % line.length;
        if (filled > 0) continue;
        take(out);
        await breathe();
        signal?.throwIfAborted();
      }
      if (row <= seen.last) return;
      // What is stored of the rest does not have to be read.
      finish(out);
      out.terminate();
    },
    flush: finish,
  });
}

/** What a byte may be, going by the ones that are known: to the left of it, above it, and above the one to the left (PNG, 9.2). */
function guess(kind: number, left: number, above: number, corner: number): number {
  if (kind === 0) return 0;
  if (kind === 1) return left;
  if (kind === 2) return above;
  if (kind === 3) return (left + above) >> 1;
  // Whichever of the three is the nearest to where they lead, if the picture goes on as evenly as that.
  const byLeft = Math.abs(above - corner);
  const byAbove = Math.abs(left - corner);
  const byCorner = Math.abs(left + above - 2 * corner);
  return byLeft <= byAbove && byLeft <= byCorner ? left : byAbove <= byCorner ? above : corner;
}
