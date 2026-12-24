import { PDFDocument, PDFRawStream, type PDFDict } from '@cantoo/pdf-lib';
import { deflateSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { readSamples } from '../src/engine/samples.ts';

const doc = await PDFDocument.create();
const packed = (bytes: Uint8Array) => PDFRawStream.of(doc.context.obj({ Filter: 'FlateDecode' }), deflateSync(bytes));
const parms = (entries: Record<string, number>): PDFDict => doc.context.obj(entries);

/** Samples with something for every way of guessing to get right and wrong. */
function grain(width: number, height: number, components: number): Uint8Array {
  let seed = 3;
  return new Uint8Array(width * height * components).map((_, at) => (at % 97) * 2 + (((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 28) & 7));
}

/** What a PNG writer does to rows: each sample becomes how far it is from a guess, with the way of guessing in front. */
function guessed(samples: Uint8Array, row: number, step: number, ways: number[]): Uint8Array {
  const out = new Uint8Array(samples.length + samples.length / row);
  for (let y = 0; y < samples.length / row; y++) {
    const way = ways[y % ways.length]!;
    out[y * (row + 1)] = way;
    for (let x = 0; x < row; x++) {
      const left = x >= step ? samples[y * row + x - step]! : 0;
      const above = y > 0 ? samples[(y - 1) * row + x]! : 0;
      const corner = x >= step && y > 0 ? samples[(y - 1) * row + x - step]! : 0;
      const paeth = () => {
        const [a, b, c] = [Math.abs(above - corner), Math.abs(left - corner), Math.abs(left + above - 2 * corner)];
        return a <= b && a <= c ? left : b <= c ? above : corner;
      };
      const guess = [0, left, above, Math.floor((left + above) / 2), paeth()][way]!;
      out[y * (row + 1) + 1 + x] = samples[y * row + x]! - guess;
    }
  }
  return out;
}

test('samples packed as they are come out as they are', () => {
  const samples = grain(20, 7, 3);
  expect(readSamples(packed(samples), undefined, 20, 7, 3)).toEqual(samples);
  expect(readSamples(packed(samples), parms({ Predictor: 1 }), 20, 7, 3)).toEqual(samples);
});

test.each([1, 3] as const)('every way a PNG guesses a row is undone, with %i samples a pixel', (components) => {
  const [width, height] = [23, 11];
  const samples = grain(width, height, components);
  for (const ways of [[0], [1], [2], [3], [4], [4, 3, 2, 1, 0]]) {
    const stream = packed(guessed(samples, width * components, components, ways));
    expect(readSamples(stream, parms({ Predictor: 15, Colors: components, Columns: width }), width, height, components), `ways ${ways}`).toEqual(samples);
  }
});

test('differences along a row, as TIFF stores them, are undone', () => {
  const [width, height, components] = [9, 4, 3];
  const samples = grain(width, height, components);
  const differences = samples.map((value, at) => (at % (width * components) < components ? value : value - samples[at - components]!));
  expect(readSamples(packed(differences), parms({ Predictor: 2, Colors: 3, Columns: width }), width, height, components)).toEqual(samples);
});

test('a picture whose rows are described differently from the picture itself is not read', () => {
  const samples = grain(10, 4, 3);
  const stream = () => packed(guessed(samples, 30, 3, [1]));
  expect(readSamples(stream(), parms({ Predictor: 15, Colors: 3, Columns: 10 }), 10, 4, 3)).toEqual(samples);
  expect(readSamples(stream(), parms({ Predictor: 15, Colors: 1, Columns: 30 }), 10, 4, 3)).toBeNull();
  expect(readSamples(stream(), parms({ Predictor: 15, Colors: 3, Columns: 5 }), 10, 4, 3)).toBeNull();
  expect(readSamples(stream(), parms({ Predictor: 15, Colors: 3, Columns: 10, BitsPerComponent: 16 }), 10, 4, 3)).toBeNull();
  expect(readSamples(stream(), parms({ Predictor: 7, Colors: 3, Columns: 10 }), 10, 4, 3)).toBeNull();
});

test('too few samples, a way of guessing nobody knows or damaged packing: not read', () => {
  const samples = grain(10, 4, 3);
  expect(readSamples(packed(samples.subarray(0, 100)), undefined, 10, 4, 3)).toBeNull();
  expect(readSamples(packed(guessed(samples, 30, 3, [1]).subarray(0, 100)), parms({ Predictor: 15, Colors: 3, Columns: 10 }), 10, 4, 3)).toBeNull();
  expect(readSamples(packed(guessed(samples, 30, 3, [9])), parms({ Predictor: 15, Colors: 3, Columns: 10 }), 10, 4, 3)).toBeNull();
  const damaged = PDFRawStream.of(doc.context.obj({ Filter: 'FlateDecode' }), new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]));
  expect(readSamples(damaged, undefined, 10, 4, 3)).toBeNull();
  // More than there should be is no harm: some writers end a picture with a spare byte.
  expect(readSamples(packed(new Uint8Array([...samples, 0, 0])), undefined, 10, 4, 3)).toEqual(samples);
});
