import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { asBytes, asText } from './bytes.ts';
import { withoutNotes } from './copy/notes.ts';
import { Digest } from './digest.ts';
import { IDENTITY, integerIn } from './objects.ts';
import { placeOfStream } from './places.ts';
import { headingIn } from './write.ts';

const name = PDFName.of;
const [SUBTYPE, IMAGE, WIDTH, HEIGHT, LENGTH] = [name('Subtype'), name('Image'), name('Width'), name('Height'), name('Length')];
const [BITS, COLOURS, MANY, MASK] = [name('BitsPerComponent'), name('ColorSpace'), name('DeviceN'), name('Mask')];
/** What it takes to unpack a picture. The last one is only for JPEG 2000: whether the picture says itself where it is see-through. */
const UNPACKING = ['Filter', 'DecodeParms', 'SMaskInData'].map(name);
/** Readers know these entries by short names too, and pdf.js goes by the short one if there are both. */
const SHORT = ['W', 'H', 'BPC', 'CS', 'IM'].map(name);

/** So many dots a swatch has across and down, unless the picture itself has fewer. Some programs cut a page into strips of eight rows. */
const [WIDE, HIGH] = [64, 8];
/** So many of them, and as many bytes, it takes to say everything: see `dotsOf`. */
const SAID = 32 + 64 + 256;
const SIZES = /(\/(?:Width|Height)\s+)(\d+)/g;
const WAYS = /(\/Filter\s*)(\/[^\s/[\]<>()]+|\[[^[\]]*\])/;
const TYPE = /\/Type\s*\/XObject/;
/** The short names of what says how it is packed. `load` has said that in full in `doc`, but in the file they are still there. */
const SHORT_WAYS = /\/(?:F|DP)(?=[\s/[<(%])/;
/** Pictures of these kinds may say themselves what their dots are made of. A swatch cannot, so that has to be written about it. */
const TELLS_ITSELF = /\/(?:JPX|JBIG2)Decode\s*\]?$/;

/**
 * A copy of the file, from its heading on, in which every picture is a swatch: a small one, whose dots say which picture it
 * stands for. `doc` is the same file, read by `load`. To unpack a scanned page takes up to half a second, and there may be
 * hundreds. This takes next to nothing, and where pdf.js draws the same swatches, it draws the same pictures. All that
 * says how the dots are to be taken stays as it is: the colours, the mask, what is see-through.
 *
 * Nothing in the file is moved for it. So a picture in the place of which not all of that can be said is left as it is. It
 * is a small one then, or a plain one, and does not take long either.
 */
export function withSwatches(file: Uint8Array, doc: PDFDocument): Uint8Array {
  const result = file.slice(headingIn(file));
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream) || object.dict.lookup(SUBTYPE) !== IMAGE) continue;
    const { dict } = object;
    const place = placeOfStream(object);
    const [width, height] = [dict.get(WIDTH), dict.get(HEIGHT)];
    if (!place || !(width instanceof PDFNumber) || !(height instanceof PDFNumber) || SHORT.some((key) => dict.has(key))) continue;

    const { at, from, to, key } = place;
    // If the file is wrong about how long the picture is, there may be other objects in what is taken for it.
    if (integerIn(dict.lookup(LENGTH)) !== to - from) continue;
    const dots = Math.min(WIDE, width.asNumber()) * Math.min(HIGH, height.asNumber());
    // Of a row that is not all there pdf.js draws nothing, nor what a mask says about it. A dot is made of up to four values, and
    // only in one kind of picture it may be more.
    const needed = Math.max(SAID, (dots * 4 * (integerIn(dict.lookup(BITS)) ?? 8)) / 8);
    const colours = dict.lookup(COLOURS);
    const isOfMany = colours instanceof PDFArray && colours.lookup(0) === MANY;
    // A list of colours that are see-through. A swatch does not have every colour, so it cannot show which ones these are.
    const hasHoles = dict.lookup(MASK) instanceof PDFArray;
    if (dots < SAID || to - from < needed || isOfMany || hasHoles) continue;
    const written = asText(result.subarray(at, from));
    const swatch = swatchOf(written);
    if (!swatch) continue;
    // The copy of a photo has nothing in it that was noted there.
    const photo = withoutNotes(object) ?? object;
    const digest = new Digest();
    for (const part of [width, height, ...UNPACKING.map((key) => photo.dict.lookup(key)), photo]) take(part, digest);
    const said = dotsOf(`${digest}`, to - from);
    result.set(asBytes(swatch), at);
    // The oldest locks do not know the word that `swatchOf` puts there, and what they lock is locked whatever it says.
    result.set(key ? key.named(said, IDENTITY) : said, from);
  }
  return result;
}

/** What is written about a picture, and in its place, just as long, what is to be written about its swatch. Null if that cannot be done. */
function swatchOf(written: string): string | null {
  const ways = WAYS.exec(written)?.[2];
  if (!ways || SHORT_WAYS.test(written) || written.match(SIZES)?.length !== 2) return null;
  const isStencil = /\/ImageMask\s+true/.test(written);
  const lacking = isStencil ? '' : (written.includes('/ColorSpace') ? '' : '/CS/G') + (written.includes('/BitsPerComponent') ? '' : '/BPC 8');
  if (lacking && !(TELLS_ITSELF.test(ways) && TYPE.test(written))) return null;
  const swatch = written
    .replace(SIZES, (_, entry: string, size: string) => entry + String(Math.min(entry.startsWith('/W') ? WIDE : HIGH, Number(size))).padStart(size.length, '0'))
    // With this word a stream says itself how it is locked, and that it is not if it says no more than that.
    .replace(WAYS, (_, entry: string) => entry + '/Crypt'.padEnd(ways.length))
    .replace(TYPE, (type) => (lacking ? lacking.padEnd(type.length) : type));
  return swatch.length === written.length ? swatch : null;
}

/** Takes in how a picture is packed, with all that it takes to unpack it, and what is packed. */
function take(part: PDFObject | undefined, digest: Digest, depth = 0): void {
  // What leads back to itself has no end.
  if (depth > 4) return;
  if (part instanceof PDFArray) for (let index = 0; index < part.size(); index++) take(part.lookup(index), digest, depth + 1);
  else if (part instanceof PDFRawStream) digest.bytes(part.getContents());
  else if (part instanceof PDFDict) {
    for (const key of part.keys()) {
      digest.text(key.toString());
      take(part.lookup(key), digest, depth + 1);
    }
  } else digest.text(String(part));
}

/** The dots of a swatch, which say this, over and over. For as many bytes as there are, and no more than a swatch can have. */
function dotsOf(digest: string, room: number): Uint8Array {
  const bits = Array.from(digest, (digit) => [8, 4, 2, 1].map((bit) => (parseInt(digit, 16) & bit ? 1 : 0))).flat();
  // First as light and dark, two to a byte: a picture may have eight dots in one. Then one by one, for a picture that has
  // only a few colours and says their numbers. After that come all the numbers there are, and with them all of its colours.
  const pairs = bits.flatMap((bit, index) => (index % 2 === 0 ? [bit * 0xf0 + bits[index + 1]! * 0x0f] : []));
  const said = Uint8Array.from([...pairs, ...bits, ...Array.from({ length: 256 }, (_, number) => number)]);
  const dots = new Uint8Array(Math.min(WIDE * HIGH * 8, room));
  for (let at = 0; at < dots.length; at += said.length) dots.set(said.subarray(0, dots.length - at), at);
  return dots;
}
