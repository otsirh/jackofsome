import { PDFArray, PDFDict, PDFName, PDFRawStream, type PDFObject } from '@cantoo/pdf-lib';
import { bareJpeg } from '@jackofsome/image/jpeg';
import { bareJpeg2000 } from '@jackofsome/image/jpeg2000';
import { unpacked } from '../content.ts';

const name = PDFName.of;
const [FILTER, PARMS] = [name('Filter'), name('DecodeParms')];

// In a PDF the colour profile inside a JPEG does not count. But pdf.js leaves it to the browser to unpack one, and Chromium and
// Safari do go by it.
const jpeg = (bytes: Uint8Array) => bareJpeg(bytes, { profile: true });
/** The two ways of storing a picture that have room for more than that. The first has a short name, which readers know as well. */
const WITH_NOTES = new Map<PDFObject | undefined, (bytes: Uint8Array) => Uint8Array | null>([[name('DCTDecode'), jpeg], [name('DCT'), jpeg], [name('JPXDecode'), bareJpeg2000]]);

/**
 * A photo without what was noted inside it: by whom, where and when it was taken, who is on it, how it looked before it was
 * cut. Programs that make a PDF put it there as it came from the camera, and no reader shows any of this. The same object if
 * there is nothing of the kind in it, and null if nobody can tell.
 */
export function withoutNotes(photo: PDFRawStream): PDFRawStream | null {
  const { dict, contents } = photo;
  const filters = listOf(dict.lookup(FILTER));
  const parms = listOf(dict.lookup(PARMS));
  const last = filters.length - 1;
  const bare = WITH_NOTES.get(filters[last]);
  if (!bare) return photo;
  const own = dict.clone();
  let stored = contents;
  if (last > 0) {
    // A program may pack once more what is packed already, or write it in letters. What is left of the photo goes without that.
    try {
      stored = unpacked(PDFRawStream.of(dict.context.obj({ Filter: filters.slice(0, last), DecodeParms: parms.slice(0, last) }), contents));
    } catch {
      return null;
    }
    own.set(FILTER, filters[last]!);
    const settings = parms[last];
    if (settings instanceof PDFDict) own.set(PARMS, settings);
    else own.delete(PARMS);
  }
  const clean = bare(stored);
  if (!clean) return null;
  return clean === stored ? photo : PDFRawStream.of(own, clean);
}

const listOf = (value: PDFObject | undefined): (PDFObject | undefined)[] =>
  value instanceof PDFArray ? value.asArray().map((_, index) => value.lookup(index)) : [value];
