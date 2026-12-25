import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { wholeJpeg } from '@jackofsome/image/jpeg';
import { readJpeg, withoutNotes } from './jpeg.ts';
import { predictorOf, readSamples } from './samples.ts';

const name = PDFName.of;

/** A picture that can be stored again as a smaller JPEG with nothing around it changed. */
export interface Picture {
  ref: PDFRef;
  /** As it is in the file. Every attempt starts from this one, never from an earlier attempt. */
  stream: PDFRawStream;
  width: number;
  height: number;
  /** Samples a pixel: one for grey, three for colour. */
  components: 1 | 3;
}

/** A picture's pixels, in the form they are handed over for storing again. */
export interface Pixels {
  width: number;
  height: number;
  components: 1 | 3;
  /** A whole JPEG, or the bare samples row by row. */
  form: 'jpeg' | 'samples';
  bytes: Uint8Array;
}

/** A smaller picture gives back too little to be worth any loss. */
const WORTH_IT = 4096;

/**
 * The pictures that are safe to store again. Left out is everything whose samples do not mean
 * plain grey or colour, or that something else in the file depends on bit for bit:
 * masks, see-through parts, inks for a press, palettes, scans in black and white only.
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

  const pictures: Picture[] = [];
  for (const [ref, stream] of images) {
    const { dict } = stream;
    const number = (key: string) => {
      const value = dict.lookup(name(key));
      return value instanceof PDFNumber ? value.asNumber() : NaN;
    };
    const [width, height] = [number('Width'), number('Height')];
    const components = samplesPerPixel(dict.lookup(name('ColorSpace')));
    if (masks.has(ref) || stream.contents.length < WORTH_IT || components === null) continue;
    const usable = width >= 1 && height >= 1 && number('BitsPerComponent') === 8
      && String(dict.lookup(name('ImageMask'))) !== 'true'
      // A list here names colours that are to be see-through, and no colour comes back from a JPEG exactly.
      && !(dict.lookup(name('Mask')) instanceof PDFArray)
      && !isBlended(dict.lookup(name('SMask')))
      && isPlain(dict.lookup(name('Decode')));
    if (!usable) continue;
    if (storedAs({ stream, width, height, components })) pictures.push({ ref, stream, width, height, components });
  }
  return pictures;
}

/** How the pixels are stored, if that is a way that can be read here: as a JPEG, or packed without loss. */
function storedAs({ stream, width, height, components }: Omit<Picture, 'ref'>): { form: Pixels['form']; parms: PDFDict | undefined } | null {
  const { dict } = stream;
  const filter = single(dict.lookup(name('Filter')));
  const parms = single(dict.lookup(name('DecodeParms')));
  if (parms !== undefined && !(parms instanceof PDFDict)) return null;
  if (filter === name('FlateDecode')) return predictorOf(parms, width, components) === null ? null : { form: 'samples', parms };
  if (filter !== name('DCTDecode')) return null;
  // The file may say how the JPEG's colours are stored, where a browser would only guess.
  if (parms?.has(name('ColorTransform'))) return null;
  const jpeg = readJpeg(stream.contents);
  return jpeg?.width === width && jpeg.height === height && jpeg.components === components ? { form: 'jpeg', parms } : null;
}

/**
 * The picture's pixels, unpacked afresh on every call. Null if they are damaged or some are missing. A reader shows the
 * rest, but a browser may make a black picture of it, and nothing would be right in the place of the original.
 * Throws if there is no room for them.
 */
export function pixelsOf(picture: Picture): Pixels | null {
  const stored = storedAs(picture);
  if (!stored) return null;
  const { stream, width, height, components } = picture;
  const bytes = stored.form === 'jpeg' ? wholeJpeg(stream.contents) : readSamples(stream, stored.parms, width, height, components);
  // A browser reads the notes in a JPEG and acts on them, which a PDF reader never does.
  return bytes && { width, height, components, form: stored.form, bytes: stored.form === 'jpeg' ? withoutNotes(bytes) : bytes };
}

/** The same picture with other pixels in it. Everything else the file says about it stays. */
export function withJpeg(doc: PDFDocument, picture: Picture, jpeg: Uint8Array, width: number, height: number): PDFRawStream {
  const dict = picture.stream.dict.clone(doc.context);
  dict.set(name('Filter'), name('DCTDecode'));
  dict.delete(name('DecodeParms'));
  dict.set(name('Width'), PDFNumber.of(width));
  dict.set(name('Height'), PDFNumber.of(height));
  return PDFRawStream.of(dict, jpeg);
}

/** A filter and its settings may stand alone or as a list of one. Longer lists come back as they are. */
function single(value: PDFObject | undefined): PDFObject | undefined {
  return value instanceof PDFArray && value.size() === 1 ? value.lookup(0) : value;
}

/**
 * One for a colour space of greys, three for one of red, green and blue, null for any other.
 * The space itself is never changed: the new JPEG holds the same kind of samples as the old picture.
 */
function samplesPerPixel(space: PDFObject | undefined): 1 | 3 | null {
  if (space === name('DeviceGray')) return 1;
  if (space === name('DeviceRGB')) return 3;
  if (!(space instanceof PDFArray)) return null;
  const kind = space.lookup(0);
  if (kind === name('CalGray')) return 1;
  if (kind === name('CalRGB')) return 3;
  if (kind !== name('ICCBased')) return null;
  const profile = space.lookup(1);
  const count = profile instanceof PDFStream ? profile.dict.lookup(name('N')) : undefined;
  const samples = count instanceof PDFNumber ? count.asNumber() : 0;
  return samples === 1 || samples === 3 ? samples : null;
}

/** Whether the see-through part was already mixed into the colours, which a JPEG's loss would undo unevenly. */
function isBlended(mask: PDFObject | undefined): boolean {
  return mask instanceof PDFStream && mask.dict.has(name('Matte'));
}

/** Whether samples mean what they usually do: nothing is said, or zero to one is said for each. */
function isPlain(decode: PDFObject | undefined): boolean {
  if (decode === undefined) return true;
  return decode instanceof PDFArray && decode.asArray().every((value, index) => value instanceof PDFNumber && value.asNumber() === index % 2);
}
