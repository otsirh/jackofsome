import { decodePDFRawStream, PDFDict, PDFName, PDFNumber, PDFRawStream, type PDFObject } from '@cantoo/pdf-lib';
import { guess } from './bytes.ts';
import { AT_ONCE, firstBytes } from './content.ts';
import { inflate } from './inflate.ts';
import { integerIn, valueIn, waysOf, type Around } from './objects.ts';

const name = PDFName.of;
const EARLY_CHANGE = name('EarlyChange');

/** The ways to pack bytes. The short names are for small pictures in a content, but pdf.js takes them here too. */
const LONG: Record<string, string> = { Fl: 'FlateDecode', LZW: 'LZWDecode', A85: 'ASCII85Decode', AHx: 'ASCIIHexDecode', RL: 'RunLengthDecode' };
/** The ways to pack pictures, and one that hardly any program knows yet. */
const NOT_HERE = ['DCT', 'DCTDecode', 'JPX', 'JPXDecode', 'CCF', 'CCITTFaxDecode', 'JBIG2Decode', 'BrotliDecode'];

/**
 * What is in a stream that belongs to the file and not to a page: a packed list of contents, or a pack of objects. Of a
 * damaged one that is everything before the damage, as in pdf.js.
 */
export function unpack({ dict, contents }: PDFRawStream, around: Around): Uint8Array {
  return waysOf(dict, around).reduce((packed, [written, parms]) => {
    const way = LONG[written.decodeText()] ?? written.decodeText();
    if (way === 'FlateDecode') return withoutGuesses(inflate(packed), parms, around);
    if (NOT_HERE.includes(way)) throw new Error('Nothing but a picture is packed like this');
    // Of a word that means nothing pdf.js takes what is there as it is.
    if (!Object.values(LONG).includes(way)) return packed;
    const early = parms instanceof PDFDict ? integerIn(valueIn(parms, around, EARLY_CHANGE)) : undefined;
    const own = around.context.obj({ Filter: way, DecodeParms: { EarlyChange: early ?? 1 } });
    const plain = firstBytes(decodePDFRawStream(PDFRawStream.of(own, packed)));
    if (plain.length === AT_ONCE) throw new Error('There is more in this stream than there is room for');
    return way === 'LZWDecode' ? withoutGuesses(plain, parms, around) : plain;
  }, contents);
}

/**
 * The rows themselves, if of each byte only the distance from a guess is stored. pdf-lib does not undo that. Nearly every
 * packed list of contents is stored so, in PNG's way: before each row a byte says how the guesses were made.
 */
function withoutGuesses(rows: Uint8Array, parms: PDFObject | undefined, around: Around): Uint8Array {
  const setting = (missing: number, ...names: string[]): number => {
    const value = parms instanceof PDFDict ? valueIn(parms, around, ...names.map(name)) : undefined;
    if (value && !(value instanceof PDFNumber)) throw new Error('Nobody can tell how these rows are stored');
    return value?.asNumber() || missing;
  };
  const way = setting(1, 'Predictor');
  if (way <= 1) return rows;
  // pdf.js does not know these, and to it there is nothing in the stream.
  if ((way > 2 && way < 10) || way > 15) return new Uint8Array();
  const pixel = setting(1, 'Colors') * setting(8, 'BPC', 'BitsPerComponent');
  /** How far back the byte to the left is, and how many bytes a row has. */
  const step = (pixel + 7) >> 3;
  const length = (setting(1, 'Columns') * pixel + 7) >> 3;
  if (way === 2 || step < 1 || length < 1) throw new Error('Rows are not stored like this in a list of contents');

  const out = new Uint8Array(Math.ceil(rows.length / (length + 1)) * length);
  let size = 0;
  for (let from = 0; from + 1 < rows.length; from += length + 1) {
    const kind = rows[from]!;
    if (kind > 4) break;
    // What is missing in the last row is zeros.
    for (let index = 0; index < length && from + 1 + index < rows.length; index++) {
      const at = size + index;
      const left = index < step ? 0 : out[at - step]!;
      const above = size === 0 ? 0 : out[at - length]!;
      const corner = index < step || size === 0 ? 0 : out[at - length - step]!;
      out[at] = rows[from + 1 + index]! + guess(kind, left, above, corner);
    }
    size += length;
  }
  return out.subarray(0, size);
}
