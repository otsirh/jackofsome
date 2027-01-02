import { PDFArray, PDFDict, PDFName, PDFNull, PDFNumber, PDFRawStream, PDFRef, PDFStream, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { wholeJpeg } from '@jackofsome/image/jpeg';
import { untilHere } from '@jackofsome/kit';
import { everyObject } from '@jackofsome/pdf/write';
import { colorsOf, inBytes, isReversed, samplesPerPixel, type Colors, type Components } from './colors.ts';
import { readJpeg, withoutNotes, type JpegInfo } from './jpeg.ts';
import { predictorOf, readSamples, unpack } from './samples.ts';
import { picturesIn } from './shown.ts';

const name = PDFName.of;

/** A picture that can be stored again as a smaller JPEG with nothing around it changed. */
export interface Picture {
  ref: PDFRef;
  /** As it is in the file. Every attempt starts from this one, never from an earlier attempt. */
  stream: PDFRawStream;
  width: number;
  height: number;
  /** Samples a pixel: one for grey, three for colour, four for the inks of a press. */
  components: Components;
  /** Its samples, if they are packed without loss. Otherwise it is a JPEG. */
  packed: Packed | null;
  /** The picture that says which parts of this one show, if there is one that can be read here. */
  mask: Mask | null;
  /**
   * Whether it has to keep every pixel, and gets smaller only by losing quality. Another colour has been mixed into it already. Most readers
   * take that out again by the mask, pixel by pixel, and macOS never does. So the colours have to stay mixed as they are.
   */
  rigid: boolean;
}

/** A picture's pixels, in the form they are handed over for storing again. */
export interface Pixels {
  width: number;
  height: number;
  components: Components;
  /** A whole JPEG, or the bare samples row by row, a byte each. Inks always come as samples. */
  form: 'jpeg' | 'samples';
  bytes: Uint8Array;
  mask?: Solidity;
}

/** How solid each part of a picture is: 255 where nothing behind it shows, 0 where it is not seen itself. Its size may be another one than the picture's. */
export interface Solidity {
  width: number;
  height: number;
  bytes: Uint8Array;
}

/** Samples that are packed, and what it takes to read them. */
interface Packed {
  stream: PDFRawStream;
  /** Only a mask is read out of a JPEG in this way. */
  isJpeg: boolean;
  parms: PDFDict | undefined;
  width: number;
  height: number;
  colors: Colors;
}

interface Mask extends Packed {
  /** Whether its samples say what is hidden, not what shows. */
  hides: boolean;
}

/** A smaller picture gives back too little to be worth any loss. */
const WORTH_IT = 4096;

/** The ways of packing that give back every byte as it was. */
const LOSSLESS: PDFObject[] = ['FlateDecode', 'LZWDecode', 'RunLengthDecode', 'ASCII85Decode', 'ASCIIHexDecode'].map(name);

/**
 * The pictures that are safe to store again. Left out is everything whose samples do not mean plain grey, plain colour
 * or the four inks of a press, everything that a JPEG would only make worse, like a scan in black and white only, and
 * what something else in the file depends on bit for bit: masks, and pictures in which one colour is to be see-through.
 */
export function findPictures(doc: PDFDocument): Picture[] {
  const images = doc.context.enumerateIndirectObjects().filter(
    (entry): entry is [PDFRef, PDFRawStream] => entry[1] instanceof PDFRawStream && entry[1].dict.lookup(name('Subtype')) === name('Image'),
  );
  // A picture that says which parts of another one show is drawn through. Any loss in it would show as a rim.
  const masks = new Set<PDFObject>();
  for (const [, { dict }] of images) {
    for (const key of ['SMask', 'Mask']) {
      const mask = dict.get(name(key));
      if (mask) masks.add(mask);
    }
  }
  // Anything on a page may be drawn through a whole drawing as well, and the pictures in that are masks like the others.
  const drawings: PDFRawStream[] = [];
  for (const object of everyObject(doc)) {
    const soft = object instanceof PDFDict && object.lookup(name('SMask'));
    const drawing = soft instanceof PDFDict && soft.lookup(name('G'));
    if (drawing instanceof PDFRawStream) drawings.push(drawing);
  }
  for (const ref of picturesIn(drawings)) masks.add(ref);

  const pictures: Picture[] = [];
  for (const [ref, stream] of images) {
    if (masks.has(ref) || stream.contents.length < WORTH_IT) continue;
    const picture = pictureIn(stream);
    if (picture) pictures.push({ ref, stream, ...picture });
  }
  return pictures;
}

/** What it takes to read the picture, or null if it is to be left alone. */
function pictureIn(stream: PDFRawStream): Omit<Picture, 'ref' | 'stream'> | null {
  const { dict } = stream;
  if (isStencil(dict)) return null;
  // A list here names colours that are to be see-through, and no colour comes back from a JPEG exactly.
  if (dict.lookup(name('Mask')) instanceof PDFArray) return null;
  const { width, height, bits } = measures(dict);
  const space = dict.lookup(name('ColorSpace'));
  const soft = dict.lookup(name('SMask'));
  const rigid = soft instanceof PDFStream && soft.dict.has(name('Matte'));
  const hard = dict.lookup(name('Mask'));
  // With anything else in the place of the soft mask, pdf.js looks at neither of the two, and shows what the other one should hide.
  if (soft && soft !== PDFNull && !(soft instanceof PDFStream) && hard instanceof PDFStream) return null;
  // A mask that does not say its size is as large as the picture to pdf.js, and with a smaller picture it would be read as another one.
  const held = [soft, hard].find((one) => one instanceof PDFStream);
  if (held && !(measures(held.dict).width > 0 && measures(held.dict).height > 0)) return null;
  // A stencil has one bit to a dot. If it says anything else, pdf.js goes by that, and hides other places than are taken for hidden here.
  if (held && held === hard && ![1, 0, NaN].includes(measures(held.dict).bits)) return null;

  let components: Components | null;
  let packed: Packed | null = null;
  if (packingOf(dict)?.isJpeg) {
    components = samplesPerPixel(space);
    if (bits !== 8 || !components || isReversed(dict.lookup(name('Decode')), components) === null) return null;
    let jpeg: JpegInfo | null = null;
    try {
      jpeg = readJpeg(jpegIn(stream) ?? new Uint8Array());
    } catch {
      // There is no room even to look at it.
    }
    if (jpeg?.width !== width || jpeg.height !== height || jpeg.components !== components) return null;
  } else {
    // Two shades are edges and nothing else, which is what a JPEG is worst at.
    packed = bits > 1 ? packedIn(stream, space, bits) : null;
    if (!packed) return null;
    const { reversed, palette } = packed.colors;
    // Reversed greys of less than a byte are other shades in macOS than everywhere else, and no new picture would look the same as the old in both.
    if (reversed && bits < 8) return null;
    // The colour mixed into it is told in the terms of the palette, which the new picture has none of.
    if (rigid && palette) return null;
    // macOS draws a soft mask as sharp as it is, but gives that of a JPEG only as many pixels as the JPEG has. In a scanned page the letters may be cut
    // out in a mask that is finer than the colours behind them, and could no longer be read there.
    const mask = soft instanceof PDFStream && measures(soft.dict);
    if (mask && (mask.width !== width || mask.height !== height)) return null;
    components = packed.colors.components;
  }
  return { width, height, components, packed, mask: maskOf(dict), rigid };
}

/** Whether it holds no colours, but the places at which one is painted. pdf.js takes a number there for a yes as well. */
const isStencil = (dict: PDFDict) => !['undefined', 'null', 'false'].includes(String(dict.lookup(name('ImageMask'))));

function measures(dict: PDFDict): { width: number; height: number; bits: number } {
  const [width, height, bits] = ['Width', 'Height', 'BitsPerComponent'].map((key) => {
    const value = dict.lookup(name(key));
    return value instanceof PDFNumber && Number.isInteger(value.asNumber()) ? value.asNumber() : NaN;
  }) as [number, number, number];
  return { width, height, bits };
}

/** How a stream is packed, with the settings for what is unpacked last. Null for ways that are not read here. */
function packingOf(dict: PDFDict): { isJpeg: boolean; parms: PDFDict | undefined } | null {
  // With F what it holds is in another file, and what is here does not count. All of these are short names as well, which are meant for the
  // pictures among the commands of a page. pdf.js goes by them in any picture, and not every reader has to.
  if (['F', 'DP', 'W', 'H', 'BPC', 'CS', 'D', 'IM'].some((key) => dict.has(name(key)))) return null;
  const [filter, parmsOf] = ['Filter', 'DecodeParms'].map((key) => dict.lookup(name(key)));
  const filters = listed(filter);
  const settings = listed(parmsOf).map((value) => (value === PDFNull ? undefined : value));
  if (settings.some((value) => value !== undefined && !(value instanceof PDFDict))) return null;
  const parms = settings[filters.length - 1] as PDFDict | undefined;
  const isJpeg = filters.at(-1) === name('DCTDecode');
  // The file may say how the JPEG's colours are stored, where a browser would only guess.
  if (isJpeg && parms?.has(name('ColorTransform'))) return null;
  // The settings are in a list if the filters are, and stand alone otherwise. pdf.js passes over any others, and a picture that was
  // read by them here would come out as another one.
  if (!isJpeg && settings.some(Boolean) && parmsOf instanceof PDFArray !== filter instanceof PDFArray) return null;
  // The guesses of rows are undone at the very end only.
  if (settings.slice(0, filters.length - 1).some((value) => value instanceof PDFDict && value.has(name('Predictor')))) return null;
  return filters.slice(0, isJpeg ? -1 : undefined).every((filter) => LOSSLESS.includes(filter!)) ? { isJpeg, parms } : null;
}

/** A filter and its settings may stand alone or as a list. */
export function listed(value: PDFObject | undefined): (PDFObject | undefined)[] {
  return value instanceof PDFArray ? value.asArray().map((_, index) => value.lookup(index)) : value === undefined ? [] : [value];
}

/** The JPEG that a stream holds, out of all that it is packed in besides. Null if that is damaged. Throws when there is no room for it. */
function jpegIn({ dict, contents }: PDFRawStream): Uint8Array | null {
  const filters = listed(dict.lookup(name('Filter')));
  if (filters.length === 1) return contents;
  const outer = dict.clone();
  outer.set(name('Filter'), dict.context.obj(filters.slice(0, -1) as PDFName[]));
  return unpack(PDFRawStream.of(outer, contents));
}

function packedIn(stream: PDFRawStream, space: PDFObject | undefined, bits: number): Packed | null {
  const { width, height } = measures(stream.dict);
  const packing = packingOf(stream.dict);
  const colors = colorsOf(space, stream.dict.lookup(name('Decode')), bits);
  if (!(width >= 1 && height >= 1) || !packing || !colors) return null;
  const { isJpeg, parms } = packing;
  return (isJpeg ? bits !== 8 : predictorOf(parms, width, colors.stored, bits) === null) ? null : { stream, isJpeg, parms, width, height, colors };
}

/** What says which parts of a picture show, and how much. Null if nothing does, or nothing that can be read here. */
function maskOf(dict: PDFDict): Mask | null {
  // Of the two, the soft one counts if both are there.
  const [soft, hard] = [dict.lookup(name('SMask')), dict.lookup(name('Mask'))];
  if (soft instanceof PDFRawStream) {
    const packed = packedIn(soft, soft.dict.lookup(name('ColorSpace')), measures(soft.dict).bits);
    return packed?.colors.components === 1 ? { ...packed, hides: false } : null;
  }
  if (!(hard instanceof PDFRawStream) || !isStencil(hard.dict)) return null;
  const packed = packedIn(hard, name('DeviceGray'), 1);
  return packed && { ...packed, hides: true };
}

/** The JPEG that a stream holds, if it is whole. */
function wholeIn(stream: PDFRawStream): Uint8Array | null {
  const jpeg = jpegIn(stream);
  return jpeg && wholeJpeg(jpeg);
}

/** What reads the samples of a JPEG is several times as large as all the rest, and few files need it. So it is fetched only then. */
const decoder = (signal?: AbortSignal) => untilHere(() => import('./decode.ts'), signal);

/** The samples, a byte each. Null if some are missing or damaged. */
async function samplesOf({ stream, isJpeg, parms, width, height, colors }: Packed, signal?: AbortSignal): Promise<Uint8Array | null> {
  const jpeg = isJpeg ? wholeIn(stream) : null;
  const samples = isJpeg
    ? jpeg && (await decoder(signal)).samplesIn(jpeg, width, height, colors.stored)
    : readSamples(stream, parms, width, height, colors.stored, colors.bits);
  return samples && inBytes(samples, width, height, colors);
}

/**
 * The picture's pixels, unpacked afresh on every call. Null if they are damaged or some are missing. A reader shows the
 * rest, but a browser may make a black picture of it, and nothing would be right in the place of the original.
 * Throws if there is no room for them, or when `signal` gives up while what reads a JPEG is still on its way.
 */
export async function pixelsOf({ stream, width, height, components, packed, mask, rigid }: Picture, signal?: AbortSignal): Promise<Pixels | null> {
  let solidity: Solidity | undefined;
  if (mask) {
    const bytes = await samplesOf(mask, signal);
    if (!bytes) return null;
    // How solid a pixel is counts only where several become one.
    if (!rigid) solidity = { width: mask.width, height: mask.height, bytes: mask.hides ? bytes.map((value) => 255 - value) : bytes };
  }
  const jpeg = packed ? null : wholeIn(stream);
  // A browser reads the notes in a JPEG and acts on them, which a PDF reader never does.
  if (jpeg && components !== 4) return { width, height, components, form: 'jpeg', bytes: withoutNotes(jpeg), mask: solidity };
  const bytes = packed ? await samplesOf(packed, signal) : jpeg && (await decoder(signal)).samplesIn(jpeg, width, height, components);
  return bytes && { width, height, components, form: 'samples', bytes, mask: solidity };
}

/** The same picture with other pixels in it. Everything else the file says about it stays. */
export function withJpeg(doc: PDFDocument, { stream, packed }: Picture, jpeg: Uint8Array, width: number, height: number): PDFRawStream {
  const dict = stream.dict.clone(doc.context);
  dict.set(name('Filter'), name('DCTDecode'));
  dict.delete(name('DecodeParms'));
  dict.set(name('Width'), PDFNumber.of(width));
  dict.set(name('Height'), PDFNumber.of(height));
  if (packed) {
    // The new samples are what the old ones stood for.
    dict.set(name('BitsPerComponent'), PDFNumber.of(8));
    dict.delete(name('Decode'));
    if (packed.colors.palette) dict.set(name('ColorSpace'), packed.colors.palette);
  }
  return PDFRawStream.of(dict, jpeg);
}
