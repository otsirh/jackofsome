import { decodePDFRawStream, PDFName, PDFNumber, type PDFDict, type PDFRawStream } from '@cantoo/pdf-lib';

/** The way in which rows were changed to pack better, by its number in the PDF: 1 for none. Null for one that is not read here. */
export function predictorOf(parms: PDFDict | undefined, width: number, components: number): number | null {
  const setting = (key: string, missing: number) => {
    const value = parms?.lookup(PDFName.of(key));
    return value instanceof PDFNumber ? value.asNumber() : missing;
  };
  const predictor = setting('Predictor', 1);
  if (predictor === 1) return predictor;
  // What the predictor was told about the rows has to be what the picture says about itself.
  const fits = setting('Colors', 1) === components && setting('BitsPerComponent', 8) === 8 && setting('Columns', 1) === width;
  return fits && (predictor === 2 || predictor >= 10) ? predictor : null;
}

/**
 * The samples of a picture that is stored without loss: a byte each, row by row. Null when
 * they are packed in a way this does not read, or some are missing. Throws when there is no room for them.
 */
export function readSamples(stream: PDFRawStream, parms: PDFDict | undefined, width: number, height: number, components: number): Uint8Array | null {
  const row = width * components;
  const predictor = predictorOf(parms, width, components);
  if (predictor === null) return null;

  let bytes: Uint8Array | null;
  try {
    bytes = decodePDFRawStream(stream).decode();
  } catch (error) {
    // The library finds fault with the packing in plain errors. Any other comes from the browser, which has no room for the samples.
    if (error instanceof RangeError || !(error instanceof Error)) throw error;
    return null;
  }
  if (predictor === 2) bytes = fromDifferences(bytes, row, components);
  else if (predictor >= 10) bytes = fromGuesses(bytes, row, components, height);
  return bytes && bytes.length >= row * height ? bytes.subarray(0, row * height) : null;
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
