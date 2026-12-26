import { decodePDFRawStream, PDFName, PDFNumber, type PDFDict, type PDFRawStream } from '@cantoo/pdf-lib';
import { firstBytes } from '@jackofsome/pdf/content';

/** The way in which rows were changed to pack better, by its number in the PDF: 1 for none. Null for one that is not read here. */
export function predictorOf(parms: PDFDict | undefined, width: number, components: number, bits = 8): number | null {
  const setting = (key: string, missing: number) => {
    const value = parms?.lookup(PDFName.of(key));
    return value instanceof PDFNumber ? value.asNumber() : missing;
  };
  const predictor = setting('Predictor', 1);
  if (predictor === 1) return predictor;
  // What the predictor was told about the rows has to be what the picture says about itself.
  const fits = setting('Colors', 1) === components && setting('BitsPerComponent', 8) === bits && setting('Columns', 1) === width;
  // TIFF's way with any other samples than bytes is hardly ever met, and of those of 4 and 16 bits macOS makes another picture than everybody else.
  return fits && ((predictor === 2 && bits === 8) || (predictor >= 10 && predictor <= 15)) ? predictor : null;
}

/** How many bytes a row of samples takes. Each row starts with a byte of its own. */
export const rowLength = (width: number, components: number, bits: number) => Math.ceil((width * components * bits) / 8);

/**
 * The samples of a picture that is stored without loss, row by row, each in as many bits as in the file. Null when
 * they are packed in a way this does not read, or some are missing. Throws when there is no room for them.
 */
export function readSamples(stream: PDFRawStream, parms: PDFDict | undefined, width: number, height: number, components: number, bits = 8): Uint8Array | null {
  const row = rowLength(width, components, bits);
  /** How far back the pixel to the left is. For pixels smaller than a byte, it is the byte before. */
  const step = Math.ceil((components * bits) / 8);
  const predictor = predictorOf(parms, width, components, bits);
  if (predictor === null) return null;

  let bytes = unpack(stream, (predictor >= 10 ? row + 1 : row) * height);
  if (!bytes) return null;
  if (predictor === 2) bytes = fromDifferences(bytes, row, step);
  else if (predictor >= 10) bytes = fromGuesses(bytes, row, step, height);
  return bytes && bytes.length >= row * height ? bytes.subarray(0, row * height) : null;
}

/** What is packed in a stream, in one way or in several, up to `most` bytes. Null if that is damaged. Throws when there is no room for it. */
export function unpack(stream: PDFRawStream, most?: number): Uint8Array | null {
  try {
    return firstBytes(decodePDFRawStream(stream), most);
  } catch (error) {
    // The library finds fault with the packing in plain errors. Any other comes from the browser, which has no room for what is in it.
    if (error instanceof RangeError || !(error instanceof Error)) throw error;
    return null;
  }
}

/** TIFF's way of making rows pack better: each sample is stored as its difference from the one to its left. */
function fromDifferences(bytes: Uint8Array, row: number, step: number): Uint8Array {
  for (let start = 0; start + row <= bytes.length; start += row) {
    for (let at = start + step; at < start + row; at++) bytes[at] = bytes[at]! + bytes[at - step]!;
  }
  return bytes;
}

/**
 * PNG's way: a byte before each row says how its samples were guessed from their neighbours
 * to the left and above, and what is stored is how far off each guess was.
 */
function fromGuesses(packed: Uint8Array, row: number, step: number, rows: number): Uint8Array | null {
  if (packed.length < (row + 1) * rows) return null;
  const samples = new Uint8Array(row * rows);
  for (let y = 0; y < rows; y++) {
    const way = packed[y * (row + 1)]!;
    if (way > 4) return null;
    const from = y * (row + 1) + 1;
    const to = y * row;
    for (let x = 0; x < row; x++) {
      const left = x >= step ? samples[to + x - step]! : 0;
      const above = y > 0 ? samples[to + x - row]! : 0;
      const corner = x >= step && y > 0 ? samples[to + x - row - step]! : 0;
      const guess = way === 0 ? 0 : way === 1 ? left : way === 2 ? above : way === 3 ? (left + above) >> 1 : nearest(left, above, corner);
      samples[to + x] = packed[from + x]! + guess;
    }
  }
  return samples;
}

/** Of the three neighbours, the one nearest to where the other two point (Paeth's guess). */
function nearest(left: number, above: number, corner: number): number {
  const toLeft = Math.abs(above - corner);
  const toAbove = Math.abs(left - corner);
  const toCorner = Math.abs(left + above - 2 * corner);
  return toLeft <= toAbove && toLeft <= toCorner ? left : toAbove <= toCorner ? above : corner;
}
