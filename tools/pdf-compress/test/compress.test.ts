import {
  concatTransformationMatrix, decodePDFRawStream, drawObject, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFRawStream, PDFRef, PDFStream, PDFString, popGraphicsState, pushGraphicsState,
  type PDFPage,
} from '@cantoo/pdf-lib';
// @ts-expect-error The decoders come without types.
import { JpegImage } from 'pdfjs-dist/legacy/image_decoders/pdf.image_decoders.mjs';
import { deflateSync } from 'node:zlib';
import '../../../packages/pdf/test/ownWorker.ts';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { rawPages, rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { attachedInEveryWay, EVERY_WAY, listedIn } from '../../../packages/pdf/test/attached.ts';
import { compress, load, type Recode } from '../src/engine/compress.ts';
import { encodeJpeg } from '../src/engine/encode.ts';
import { BEST, COARSEST, FLOOR } from '../src/engine/levels.ts';
import { codec, fakeJpeg, jpeg, make, n, noise, numberOf, page, picture, run, scan, shownOn, texts } from './helpers.ts';

/** Shows a picture on a page that was drawn with the library's own tools. Returns the name it got. */
function show(added: PDFPage, ref: PDFRef, [x, y, width, height]: [number, number, number, number]): string {
  const name = added.node.newXObject('Im', ref);
  added.pushOperators(pushGraphicsState(), concatTransformationMatrix(width, 0, 0, height, x, y), drawObject(name), popGraphicsState());
  return name.decodeText();
}

/** What a page draws, command by command. */
async function contentOf(bytes: Uint8Array, pageIndex: number): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPages()[pageIndex]!.node.Contents();
  const parts = contents instanceof PDFArray ? contents.asArray().map((part) => doc.context.lookup(part) as PDFRawStream) : [contents as PDFRawStream];
  return parts.map((part) => Buffer.from(decodePDFRawStream(part).decode()).toString('latin1')).join('\n');
}

/** Everything a picture says about itself, apart from where in the file the things it names are kept. */
const entries = (stream: PDFRawStream) => stream.dict.entries().map(([key, value]) => `${key} ${value instanceof PDFRef ? 'kept elsewhere' : value}`);

const A4: [number, number] = [595, 842];
const FULL = 'q 595 0 0 842 0 0 cm /Im0 Do Q';

// ------------------------------------------------------------- what stays

test('text stays text', async () => {
  let photo = '';
  const source = await make((doc) => {
    const first = doc.addPage(A4);
    first.drawText('Application form, page one', { x: 40, y: 780 });
    photo = show(first, jpeg(doc, 2000, 1500, 900_000), [40, 300, 400, 300]);
    doc.addPage(A4).drawText('Signed and dated, page two', { x: 40, y: 780 });
  });
  const result = await run(source, 300_000, codec().recode);

  expect(result.size).toBeLessThanOrEqual(300_000);
  expect(result.recoded).toBe(1);
  expect(numberOf(await shownOn(result.file, photo), 'Width')).toBeLessThan(2000);
  expect(await texts(result.file)).toEqual(['Application form, page one', 'Signed and dated, page two']);
  // The words are still drawn by the same commands with the same font, not turned into a picture of them.
  for (const index of [0, 1]) expect(await contentOf(result.file, index)).toBe(await contentOf(source, index));
  const fonts = (await PDFDocument.load(result.file)).getPages().map((added) => added.node.Resources()!.lookup(n('Font'), PDFDict).keys().length);
  expect(fonts).toEqual([1, 1]);
});

test.each([[''], ['secret']])('files that are attached to the document stay in it, whichever way they are stored (password "%s")', async (password) => {
  const source = attachedInEveryWay(password ? { lock: { revision: 4, user: password } } : {});
  const result = await run(source, 1000, codec().recode, { password });
  expect(result.bytes).not.toBeNull();
  expect(await listedIn(result.file)).toEqual(EVERY_WAY);
});

test('attached files that are locked apart from the rest stay as they are, for nobody knows how they could be packed', async () => {
  const source = attachedInEveryWay({ lock: { revision: 4, user: 'secret', onlyFiles: true } });
  const result = await run(source, 1000, codec().recode, { password: '' });
  expect(result.bytes).not.toBeNull();
  expect(await listedIn(result.file, 'secret')).toEqual(EVERY_WAY);

  // Whatever can be taken for a row of runs soon seems to be over, and the rest of it would be thrown away.
  const runs = Buffer.concat(Array.from({ length: 300 }, (_, index) => Buffer.concat([Uint8Array.of(127), noise(128, index + 1)])).concat(Buffer.of(128)));
  const file = rawPdf('invoice.pdf', {
    ...rawPages(['Invoice'], '/Annots [<< /Type /Annot /Subtype /FileAttachment /Rect [9 9 9 9] /FS << /UF (b) /EF << /F 11 0 R >> >> >>]'),
    1: '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles << /Names [(1) << /F (a) /EF << /F 10 0 R >> >>] >> >> >>',
    // One of them does not say that it is a file.
    10: stream(runs, '/Type /EmbeddedFile /Filter /RunLengthDecode'), 11: stream(runs, '/Filter /RunLengthDecode'), 12: stream('Old '.repeat(5000)),
  }, { lock: { revision: 4, user: 'secret', onlyFiles: true } });
  const { file: made } = await run(file.bytes, 1000, codec().recode, { password: '' });
  const locked = async (bytes: Uint8Array) => (await load(bytes, '')).context.enumerateIndirectObjects().flatMap(([ref, object]) => ([10, 11].includes(ref.objectNumber) ? [(object as PDFRawStream).contents] : []));
  expect(await locked(made)).toEqual(await locked(file.bytes));
});

describe('the file never comes out larger', () => {
  test('a file of text alone is written anew at most', async () => {
    const source = await make((doc) => {
      for (const line of ['One', 'Two', 'Three']) doc.addPage(A4).drawText(line, { x: 40, y: 780 });
    });
    const { recode, calls } = codec();
    const result = await run(source, 100, recode);
    expect(result.size).toBeLessThanOrEqual(source.length);
    expect(result.size).toBeGreaterThan(100);
    expect(result.recoded).toBe(0);
    expect(calls).toEqual([]);
    expect(await texts(result.file)).toEqual(['One', 'Two', 'Three']);
  });

  test('pictures that would only grow are left, however low the limit', async () => {
    const source = await make((doc) => scan(doc, 2, 1000, 1400, 60_000));
    const { recode, calls } = codec(5);
    const result = await run(source, 50_000, recode);
    expect(calls.length).toBeGreaterThan(0);
    expect(result.size).toBeLessThanOrEqual(source.length);
    expect(result.recoded).toBe(0);
    expect((await shownOn(result.file, 'Im0')).contents).toEqual((await shownOn(source, 'Im0')).contents);
  });

  test('a gain too small to be worth any loss is not taken', async () => {
    const source = await make((doc) => scan(doc, 1, 1000, 1400, 500_000));
    // Whatever is asked for, this makes a picture hardly smaller than the original, as a level no rougher than the picture does.
    const barely: Recode = async ({ components }, { width, height }) => fakeJpeg(width, height, components, 485_000);
    const result = await run(source, 100_000, barely);
    // Left as it was, which is not the same as having gone wrong.
    expect(result).toMatchObject({ recoded: 0, failed: 0 });
    expect((await shownOn(result.file, 'Im0')).contents.length).toBe(500_000);
  });

  test('a result that is no smaller than the original is not offered', async () => {
    const source = await make((doc) => scan(doc, 1, 1000, 1400, 500_000));
    // Said to have been a thousand bytes before: nothing made from it can be smaller than that.
    expect(await compress(await load(source), 1000, { limit: 500, recode: codec().recode })).toMatchObject({ bytes: null, recoded: 0 });
    expect(await compress(await load(source), 1000, { limit: 10_000_000, recode: codec().recode })).toMatchObject({ bytes: null, recoded: 0 });
  });
});

// --------------------------------------------------- pictures left alone

test('pictures of any kind it does not know for safe are left alone, byte for byte', async () => {
  const flat = (length: number, seed: number) => deflateSync(noise(length, seed));
  const palette = (base: string | PDFArray, colors: number, bytes: number) => ['Indexed', base, colors - 1, PDFHexString.of('0a'.repeat(bytes))];
  const spot = ['Separation', 'Gold', 'DeviceRGB', { FunctionType: 2, Domain: [0, 1], C0: [1, 1, 1], C1: [0.8, 0.6, 0], N: 1 }];
  const kinds: Record<string, (doc: PDFDocument) => PDFRef> = {
    Lab: (doc) => picture(doc, flat(30_000, 3), { Width: 100, Height: 100, ColorSpace: ['Lab', { WhitePoint: [0.95, 1, 1.09] }], Filter: 'FlateDecode' }),
    // The file says of its profile how far the samples run, and not from zero to one as those of red, green and blue do.
    LabByAProfile: (doc) => picture(doc, flat(30_000, 40), {
      Width: 100, Height: 100, Filter: 'FlateDecode',
      ColorSpace: ['ICCBased', doc.context.register(doc.context.stream(noise(500, 41), { N: 3, Range: [0, 100, -128, 127, -128, 127] }))],
    }),
    Spot: (doc) => picture(doc, flat(10_000, 4), { Width: 100, Height: 100, Filter: 'FlateDecode', ColorSpace: spot }),
    // As many samples as the four inks of a press have, but the last two are others.
    Inks: (doc) => picture(doc, flat(40_000, 42), {
      Width: 100, Height: 100, Filter: 'FlateDecode',
      ColorSpace: ['DeviceN', ['Cyan', 'Magenta', 'Gold', 'Varnish'], 'DeviceCMYK', doc.context.register(doc.context.stream('{ pop pop 0 0 }', {
        FunctionType: 4, Domain: [0, 1, 0, 1, 0, 1, 0, 1], Range: [0, 1, 0, 1, 0, 1, 0, 1],
      }))],
    }),
    SpotPalette: (doc) => picture(doc, flat(10_000, 15), { Width: 100, Height: 100, Filter: 'FlateDecode', ColorSpace: palette(doc.context.obj(spot), 256, 256) }),
    // Colours are missing in its palette, and readers do not agree on what to show for them.
    ShortPalette: (doc) => picture(doc, flat(10_000, 16), { Width: 100, Height: 100, Filter: 'FlateDecode', ColorSpace: palette('DeviceRGB', 256, 700) }),
    // In brackets, that may also be one of a locked file, out of which backslashes are lost.
    LongPalette: (doc) => picture(doc, flat(10_000, 25), { Width: 100, Height: 100, Filter: 'FlateDecode', ColorSpace: ['Indexed', 'DeviceRGB', 255, PDFString.of('a'.repeat(769))] }),
    OddlyAskedPalette: (doc) => picture(doc, flat(10_000, 17), {
      Width: 100, Height: 100, Filter: 'FlateDecode', ColorSpace: palette('DeviceRGB', 256, 768), Decode: [0, 100],
    }),
    ReversedPalette: (doc) => picture(doc, flat(10_000, 26), {
      Width: 100, Height: 100, Filter: 'FlateDecode', ColorSpace: palette('DeviceRGB', 256, 768), Decode: [255, 0],
    }),
    PaletteInAJpeg: (doc) => picture(doc, fakeJpeg(800, 600, 1, 50_010), { Width: 800, Height: 600, ColorSpace: palette('DeviceRGB', 256, 768), Filter: 'DCTDecode' }),
    Stencil: (doc) => picture(doc, noise(20_000, 5), {
      Width: 1700, Height: 2200, ImageMask: true, BitsPerComponent: 1, Filter: 'CCITTFaxDecode', DecodeParms: { K: -1, Columns: 1700 },
    }),
    Jbig2: (doc) => picture(doc, noise(20_000, 6), { Width: 1700, Height: 2200, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'JBIG2Decode' }),
    Jpx: (doc) => picture(doc, noise(20_000, 7), { Width: 800, Height: 600, ColorSpace: 'DeviceRGB', Filter: 'JPXDecode' }),
    BlackAndWhite: (doc) => picture(doc, flat(10_000, 9), { Width: 400, Height: 200, ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'FlateDecode' }),
    TwoShades: (doc) => picture(doc, flat(10_000, 18), { Width: 400, Height: 200, ColorSpace: palette('DeviceRGB', 2, 6), BitsPerComponent: 1, Filter: 'FlateDecode' }),
    // Its loss would come out three times as large.
    Stretched: (doc) => jpeg(doc, 800, 600, 50_002, { Decode: [-1, 2, -1, 2, -1, 2] }),
    // Chrome shows these three in the colours of the space, and plain bytes, as in a JPEG, as if it were any space.
    CalibratedPalette: (doc) => picture(doc, flat(10_000, 36), {
      Width: 100, Height: 100, Filter: 'FlateDecode', ColorSpace: palette(doc.context.obj(['CalRGB', { WhitePoint: [0.95, 1, 1.09], Gamma: [2.2, 2.2, 2.2] }]), 256, 768),
    }),
    CalibratedAndReversed: (doc) => picture(doc, flat(30_000, 37), {
      Width: 100, Height: 100, Filter: 'FlateDecode', ColorSpace: ['CalRGB', { WhitePoint: [0.95, 1, 1.09] }], Decode: [1, 0, 1, 0, 1, 0],
    }),
    CalibratedAndSmall: (doc) => picture(doc, flat(15_000, 38), {
      Width: 200, Height: 100, Filter: 'FlateDecode', ColorSpace: ['CalRGB', { WhitePoint: [0.95, 1, 1.09] }], BitsPerComponent: 2,
    }),
    // The next six look different in macOS and in pdf.js. Whichever is right, a new picture could look like the old one in only one of them.
    PartOfTheWay: (doc) => picture(doc, flat(30_000, 27), { Width: 100, Height: 100, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode', Decode: [0.2, 0.9, 0, 1, 0, 1] }),
    SaidTooShortly: (doc) => picture(doc, flat(30_000, 31), { Width: 100, Height: 100, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode', Decode: [0, 1] }),
    OneReversed: (doc) => picture(doc, flat(80_000, 28), { Width: 100, Height: 100, ColorSpace: 'DeviceCMYK', BitsPerComponent: 16, Filter: 'FlateDecode', Decode: [0, 1, 1, 0, 0, 1, 1, 0] }),
    ReversedHalfBytes: (doc) => picture(doc, flat(5000, 29), { Width: 100, Height: 100, ColorSpace: 'DeviceGray', BitsPerComponent: 4, Filter: 'FlateDecode', Decode: [1, 0] }),
    HalfBytesApart: (doc) => picture(doc, flat(5000, 20), {
      Width: 100, Height: 100, ColorSpace: 'DeviceGray', BitsPerComponent: 4, Filter: 'FlateDecode', DecodeParms: { Predictor: 2, BitsPerComponent: 4, Columns: 100 },
    }),
    TwoBytesApart: (doc) => picture(doc, flat(60_000, 30), {
      Width: 100, Height: 100, ColorSpace: 'DeviceRGB', BitsPerComponent: 16, Filter: 'FlateDecode', DecodeParms: { Predictor: 2, BitsPerComponent: 16, Colors: 3, Columns: 100 },
    }),
    ColourKeyed: (doc) => jpeg(doc, 800, 600, 50_003, { Mask: [250, 255, 250, 255, 250, 255] }),
    ToldHowToRead: (doc) => jpeg(doc, 800, 600, 50_004, { DecodeParms: { ColorTransform: 0 } }),
    OtherSizeInside: (doc) => picture(doc, fakeJpeg(640, 480, 3, 50_006), { Width: 800, Height: 600, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode' }),
    GreyInside: (doc) => picture(doc, fakeJpeg(800, 600, 1, 50_007), { Width: 800, Height: 600, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode' }),
    // Its rows are packed as if each sample were a pixel. Any reader makes sense of that, and nothing is wrong with the picture.
    RowsToldOtherwise: (doc) => picture(doc, flat(30_100, 14), {
      Width: 100, Height: 100, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode', DecodeParms: { Predictor: 15, Colors: 1, Columns: 300 },
    }),
    // The guesses are not about the samples here, but about what they are packed in.
    GuessedOutside: (doc) => picture(doc, flat(30_100, 19), {
      Width: 100, Height: 100, ColorSpace: 'DeviceRGB', Filter: ['FlateDecode', 'FlateDecode'], DecodeParms: [{ Predictor: 15, Colors: 3, Columns: 100 }, null],
    }),
    // PNG has ways of guessing with the numbers from 10 to 15.
    GuessedInNoKnownWay: (doc) => picture(doc, flat(30_100, 39), {
      Width: 100, Height: 100, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode', DecodeParms: { Predictor: 16, Colors: 3, Columns: 100 },
    }),
    StencilByANumber: (doc) => picture(doc, flat(10_000, 46), { Width: 100, Height: 100, ColorSpace: 'DeviceGray', Filter: 'FlateDecode', ImageMask: 1 }),
    // pdf.js takes such a mask for as wide as the picture, and with a narrower one it would be another mask.
    MaskOfNoWidth: (doc) => jpeg(doc, 800, 600, 50_011, { SMask: picture(doc, noise(1300, 49), { Height: 10, ColorSpace: 'DeviceGray' }) }),
    // A stencil has one bit to a dot, whatever it says. pdf.js believes this one, and shows other parts of the picture.
    StencilOfTwoBits: (doc) => picture(doc, flat(30_000, 50), {
      Width: 100, Height: 100, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode',
      Mask: picture(doc, noise(2500, 51), { Width: 100, Height: 100, ImageMask: true, BitsPerComponent: 2 }),
    }),
    // Something is in the place of the soft mask that is none. pdf.js does not look at the other one then, and shows what that hides.
    NoMaskInItsPlace: (doc) => picture(doc, flat(30_000, 47), {
      Width: 100, Height: 100, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode', SMask: 1,
      Mask: picture(doc, noise(1300, 48), { Width: 100, Height: 100, ImageMask: true }),
    }),
    // The settings are in a list and the way of packing is not, or the other way round. pdf.js passes over them then, and shows the guesses.
    SettingsInAList: (doc) => picture(doc, flat(30_100, 43), {
      Width: 100, Height: 100, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode', DecodeParms: [{ Predictor: 2, Colors: 3, Columns: 100 }],
    }),
    SettingsAlone: (doc) => picture(doc, flat(30_100, 44), {
      Width: 100, Height: 100, ColorSpace: 'DeviceRGB', Filter: ['FlateDecode'], DecodeParms: { Predictor: 2, Colors: 3, Columns: 100 },
    }),
    // By the short name of Decode, which pdf.js goes by here as well.
    AskedForShort: (doc) => picture(doc, flat(10_000, 45), { Width: 100, Height: 100, Filter: 'FlateDecode', ColorSpace: palette('DeviceRGB', 256, 768), D: [255, 0] }),
    InAnotherFile: (doc) => jpeg(doc, 800, 600, 50_011, { F: PDFString.of('photo.jpg') }),
    NotAJpeg: (doc) => picture(doc, noise(50_008, 11), { Width: 800, Height: 600, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode' }),
    Tiny: (doc) => jpeg(doc, 64, 64, 3000),
    // Says which parts of the next one show. On its own it is a plain grey picture.
    Mask: (doc) => picture(doc, flat(40_000, 12), { Width: 200, Height: 200, ColorSpace: 'DeviceGray', Filter: 'FlateDecode' }),
    // Letters may be cut out in a mask that is finer than what is behind them. macOS gives the soft mask of a JPEG only as many pixels as the JPEG has.
    FinerMask: (doc) => picture(doc, flat(30_000, 32), {
      Width: 100, Height: 100, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode',
      SMask: picture(doc, flat(40_000, 33), { Width: 200, Height: 200, ColorSpace: 'DeviceGray', Filter: 'FlateDecode' }),
    }),
    CoarserMask: (doc) => picture(doc, flat(30_000, 34), {
      Width: 100, Height: 100, ColorSpace: 'DeviceRGB', Filter: 'FlateDecode',
      SMask: picture(doc, flat(5000, 35), { Width: 100, Height: 50, ColorSpace: 'DeviceGray', Filter: 'FlateDecode' }),
    }),
    // Another colour has been mixed into it already, and the mask names that one by its place in the palette.
    MixedPalette: (doc) => picture(doc, flat(10_000, 21), {
      Width: 100, Height: 100, ColorSpace: palette('DeviceRGB', 256, 768), Filter: 'FlateDecode',
      SMask: picture(doc, flat(10_000, 22), { Width: 100, Height: 100, ColorSpace: 'DeviceGray', Filter: 'FlateDecode', Matte: [0] }),
    }),
  };
  const names = Object.keys(kinds);
  const source = await make((doc) => {
    const refs = Object.fromEntries(names.map((name) => [name, kinds[name]!(doc)]));
    const known = jpeg(doc, 800, 600, 200_000, { SMask: refs.Mask! });
    page(doc, A4, ['Known', ...names].map((name) => `q 200 0 0 150 0 0 cm /${name} Do Q`).join('\n'), { Known: known, ...refs });
  });
  const { recode, calls } = codec();
  const result = await run(source, 1, recode);

  expect(result).toMatchObject({ recoded: 1, failed: 0, broken: 0 });
  expect((await shownOn(result.file, 'Known')).contents.length).toBeLessThan(100_000);
  // Only the one picture ever reached the codec.
  expect(calls.length).toBe(result.passes.length);
  for (const name of names) {
    const [before, after] = [await shownOn(source, name), await shownOn(result.file, name)];
    expect(after.contents, name).toEqual(before.contents);
    expect(entries(after), name).toEqual(entries(before));
  }
  const mask = (await shownOn(result.file, 'Known')).dict.lookup(n('SMask'), PDFStream) as PDFRawStream;
  expect(mask.contents).toEqual((await shownOn(source, 'Mask')).contents);
});

test('what the codec cannot make, or makes wrongly, is left as it was', async () => {
  const widths = { Fine: 1000, Refused: 1001, WrongKind: 1002, Grown: 1003, Rubbish: 1004 };
  const source = await make((doc) => {
    const pictures = Object.fromEntries(Object.entries(widths).map(([name, width]) => [name, jpeg(doc, width, 1400, 300_000 + width)]));
    page(doc, A4, Object.keys(widths).map((name) => `q 595 0 0 842 0 0 cm /${name} Do Q`).join(' '), pictures);
  });
  const { recode } = codec();
  const faulty: Recode = async (pixels, size, quality, least) => {
    if (pixels.width === widths.Refused) return null;
    if (pixels.width === widths.WrongKind) return fakeJpeg(size.width, size.height, 1, 1000);
    if (pixels.width === widths.Grown) return fakeJpeg(pixels.width * 2, pixels.height * 2, 3, 1000);
    if (pixels.width === widths.Rubbish) return noise(1000);
    return recode(pixels, size, quality, least);
  };
  const result = await run(source, 1, faulty);

  // The caller is told how many, so that it does not take the pictures to be as small as they get.
  expect(result).toMatchObject({ recoded: 1, failed: 4 });
  expect((await shownOn(result.file, 'Fine')).contents.length).toBeLessThan(100_000);
  for (const name of ['Refused', 'WrongKind', 'Grown', 'Rubbish']) {
    expect((await shownOn(result.file, name)).contents, name).toEqual((await shownOn(source, name)).contents);
  }
});

test('a browser that has no room for a picture may make a smaller one, but none that is too small to be read', async () => {
  const source = await make((doc) => scan(doc, 1, 2480, 3508, 300_000));
  const { recode, calls } = codec();
  const withRoomFor = (part: number): Recode => (pixels, { width, height }, quality, least) => {
    expect(least).toEqual({ width: 595, height: 842 });
    return recode(pixels, { width: Math.round(width * part), height: Math.round(height * part) }, quality, least);
  };
  const half = await run(source, 250_000, withRoomFor(0.5));
  expect(calls[0]).toMatchObject({ width: 1240, height: 1754, quality: BEST });
  expect(half).toMatchObject({ recoded: 1, failed: 0 });
  expect(numberOf(await shownOn(half.file, 'Im0'), 'Width')).toBe(1240);
  // A fifth is less than the harshest level would leave.
  expect(await run(source, 250_000, withRoomFor(0.2))).toMatchObject({ recoded: 0, failed: 1 });
});

describe('a picture that there is no room to unpack', () => {
  afterEach(() => void vi.unstubAllGlobals());

  // The samples are unpacked into an array that doubles until they fit, and put back from the guesses in another one.
  test.each([['into', 1 << 18], ['out of', 500 * 400]])('is left as it was, and is not called damaged: %s guesses', async (_, tooMuch) => {
    const guessed = noise(501 * 400).map((byte, at) => (at % 501 === 0 ? 0 : byte));
    const bytes = new Uint8Array(deflateSync(guessed));
    const source = await make((doc) => {
      const large = picture(doc, bytes, {
        Width: 500, Height: 400, ColorSpace: 'DeviceGray', Filter: 'FlateDecode', DecodeParms: { Predictor: 15, Columns: 500 },
      });
      page(doc, A4, 'q 595 0 0 842 0 0 cm /Large Do /Fine Do Q', { Large: large, Fine: jpeg(doc, 2000, 1500, 600_000) });
    });
    vi.stubGlobal('Uint8Array', new Proxy(Uint8Array, {
      construct(array, args) {
        if (args[0] === tooMuch) throw new RangeError('Array buffer allocation failed');
        return Reflect.construct(array, args) as Uint8Array;
      },
    }));
    const result = await run(source, 1, codec().recode);

    expect(result).toMatchObject({ recoded: 1, failed: 1, broken: 0 });
    expect((await shownOn(result.file, 'Large')).contents).toEqual(bytes);
  });
});

describe('a picture that is not whole', () => {
  const [width, height] = [500, 400];
  const photo = encodeJpeg(noise(width * height), width, height, 1, 0.8);
  const samples = noise(width * height, 2);
  /** A file with this picture on a page, and a whole one next to it. */
  const withPicture = (bytes: Uint8Array, filter: 'DCTDecode' | 'FlateDecode') => make((doc) => {
    const odd = picture(doc, bytes, { Width: width, Height: height, ColorSpace: 'DeviceGray', Filter: filter });
    page(doc, A4, 'q 595 0 0 842 0 0 cm /Odd Do /Fine Do Q', { Odd: odd, Fine: jpeg(doc, 2000, 1500, 600_000) });
  });

  // Every reader shows what there is of it. A browser may make a black one of it, and that must not take its place.
  test.each<[string, Uint8Array, 'DCTDecode' | 'FlateDecode']>([
    ['a JPEG that was cut off', photo.subarray(0, photo.length / 2), 'DCTDecode'],
    ['a JPEG that lacks its last bytes', photo.subarray(0, -200), 'DCTDecode'],
    ['a JPEG that is empty from the middle on', photo.map((byte, at) => (at < photo.length / 2 ? byte : 0)), 'DCTDecode'],
    ['too few samples', new Uint8Array(deflateSync(samples.subarray(0, samples.length / 2))), 'FlateDecode'],
    ['samples whose packing was cut off', new Uint8Array(deflateSync(samples).subarray(0, 50_000)), 'FlateDecode'],
  ])('%s stays byte for byte as it is, and is counted apart from those that the browser could not make', async (_, bytes, filter) => {
    const source = await withPicture(bytes, filter);
    const { recode, calls } = codec();
    const result = await run(source, 1, recode);

    expect(result).toMatchObject({ recoded: 1, failed: 0, broken: 1 });
    expect((await shownOn(result.file, 'Odd')).contents).toEqual(bytes);
    expect((await shownOn(result.file, 'Fine')).contents.length).toBeLessThan(100_000);
    expect(calls.filter(({ components }) => components === 1)).toEqual([]);
  });

  // Three bytes are a part of its last 8 by 8 pixels.
  test.each([0, 3])('a JPEG that lacks only the marker of its end, and %i bytes before it, is whole, and is handed over with that marker', async (more) => {
    const left = photo.subarray(0, -2 - more);
    const source = await withPicture(left, 'DCTDecode');
    const given: Uint8Array[] = [];
    const { recode } = codec();
    const result = await run(source, 1, (pixels, ...asked) => {
      if (pixels.components === 1) given.push(pixels.bytes);
      return recode(pixels, ...asked);
    });

    expect(result).toMatchObject({ recoded: 2, failed: 0, broken: 0 });
    expect(given[0]).toEqual(new Uint8Array([...left, 0xff, 0xd9]));
  });
});

// ------------------------------------------------------------- the limit

describe('the limit', () => {
  test('leaves the pictures the room that their palettes took, for those go along with them', async () => {
    const source = await make((doc) => {
      const pictures = Object.fromEntries(Array.from({ length: 6 }, (_, index) => [`Im${index}`, picture(doc, deflateSync(noise(10_000, 50 + index)), {
        Width: 100, Height: 100, Filter: 'FlateDecode', ColorSpace: ['Indexed', 'DeviceRGB', 255, PDFHexString.of(Buffer.from(noise(768, 60 + index)).toString('hex'))],
      })]));
      page(doc, A4, Object.keys(pictures).map((name) => `q 72 0 0 72 0 0 cm /${name} Do Q`).join('\n'), pictures);
    });
    // With these palettes, what is not a picture takes eleven thousand bytes, and without them one and a half.
    const { recode, calls } = codec(0.05);
    const result = await run(source, 6000, recode);
    expect(result).toMatchObject({ recoded: 6, failed: 0, broken: 0 });
    expect(result.size).toBeLessThanOrEqual(6000);
    expect(result.rest).toBeLessThan(2500);
    // They fit as they are at the mildest level, and need not get any coarser.
    expect(new Set(calls.map(({ quality }) => quality))).toEqual(new Set([BEST]));
  });

  test('a limit that the finest setting meets gets the finest setting', async () => {
    const source = await make((doc) => scan(doc, 4));
    const { recode, calls } = codec();
    const result = await run(source, 5_000_000, recode);
    expect(source.length).toBeGreaterThan(6_000_000);
    expect(result.size).toBeLessThanOrEqual(5_000_000);
    expect(result.passes.length).toBe(1);
    expect(calls).toHaveLength(4);
    // Scanned at 300 dots to an inch: no pixel is lost, and the quality is the best there is.
    for (const call of calls) expect(call).toMatchObject({ width: 2480, height: 3508, quality: BEST, form: 'jpeg', components: 3 });
  });

  test.each([3_000_000, 2_000_000, 1_000_000, 500_000, 250_000])('a file is pressed to just under %i bytes, and no further', async (limit) => {
    const source = await make((doc) => scan(doc, 4));
    const result = await run(source, limit, codec().recode);
    expect(result.size).toBeLessThanOrEqual(limit);
    expect(result.size).toBeGreaterThan(limit * 0.8);
    expect(result.recoded).toBe(4);
    expect(result.passes.length).toBeLessThanOrEqual(6);
  });

  test.each([400_000, 250_000, 150_000, 100_000, 70_000, 45_000])('pictures that give way slowly, each in its own way, still end just under %i bytes', async (limit) => {
    const source = await make((doc) => {
      // Photos from a phone, shown small, and a chart shown large: a level takes pixels from the photos long before it takes any from the chart.
      const pictures = { Photo: jpeg(doc, 4032, 3024, 2_500_000), Other: jpeg(doc, 4032, 3024, 1_100_000), Chart: jpeg(doc, 1600, 1000, 900_000) };
      page(doc, A4, 'q 216 0 0 162 40 640 cm /Photo Do Q q 216 0 0 162 300 640 cm /Other Do Q q 500 0 0 312 40 200 cm /Chart Do Q', pictures);
    });
    // Fewer pixels buy less than their share, as in a real JPEG, and a picture with more in it takes more bytes.
    const slow: Recode = async ({ components, bytes }, { width, height }, quality) =>
      fakeJpeg(width, height, components, Math.round((width * height) ** 0.8 * quality * (bytes.length / 500_000)));
    const result = await run(source, limit, slow);

    expect(result.size).toBeLessThanOrEqual(limit);
    expect(result.size).toBeGreaterThan(limit * 0.8);
    expect(result.passes.length).toBeLessThanOrEqual(5);
  });

  test('pixels go only after the quality has gone as low as it may', async () => {
    const source = await make((doc) => scan(doc, 4));
    const mild = codec();
    await run(source, 2_500_000, mild.recode);
    const kept = mild.calls.slice(-4);
    for (const call of kept) expect(call.width).toBe(2480);
    expect(kept[0]!.quality).toBeLessThan(BEST);

    const harsh = codec();
    await run(source, 500_000, harsh.recode);
    for (const call of harsh.calls.slice(-4)) {
      expect(call.width).toBeLessThan(2480);
      expect(call.quality).toBeCloseTo(FLOOR);
    }
  });

  test('when the rest of the file is over the limit, it says how far it got', async () => {
    const source = await make((doc) => {
      scan(doc, 2);
      // Stands for fonts and drawings: kept in the file, and nothing this may touch.
      doc.catalog.set(n('Fonts'), doc.context.register(doc.context.stream(noise(3_000_000))));
    });
    const { recode, calls } = codec();
    const result = await run(source, 1_000_000, recode);

    expect(result.rest).toBeGreaterThan(3_000_000);
    expect(result.rest).toBeLessThan(3_010_000);
    expect(result.size).toBeGreaterThan(1_000_000);
    expect(result.size).toBeLessThan(source.length);
    // No setting could do it, so the harshest one is used and nothing else is tried.
    expect(result.passes.length).toBe(1);
    for (const call of calls) expect(call).toMatchObject({ width: 595, height: 842, quality: expect.closeTo(FLOOR, 6) });
    expect(result.size).toBeLessThan(result.rest + 2 * 595 * 842 * 0.12 * FLOOR ** 2 + 5000);
  });

  test('when the pictures themselves cannot get that small, it gives the smallest it can make', async () => {
    const source = await make((doc) => scan(doc, 4));
    const { recode, calls } = codec();
    const result = await run(source, 20_000, recode);
    expect(result.size).toBeGreaterThan(20_000);
    expect(result.rest).toBeLessThan(20_000);
    expect(result.recoded).toBe(4);
    expect(calls.slice(-4).every((call) => call.width === Math.round((2480 * COARSEST) / 300))).toBe(true);
  });

  test('a file that only needed writing anew loses nothing', async () => {
    const source = await make((doc) => {
      // A long form: thousands of small things, each kept loosely.
      for (let index = 0; index < 300; index++) doc.addPage(A4).drawText(`Line ${index}`, { x: 40, y: 780 });
      page(doc, A4, FULL, { Im0: jpeg(doc, 1000, 1400, 100_000) });
    });
    const limit = Math.round(source.length * 0.9);
    const { recode, calls } = codec();
    const result = await run(source, limit, recode);

    expect(result.size).toBeLessThanOrEqual(limit);
    expect(result.recoded).toBe(0);
    expect(calls).toEqual([]);
    expect((await shownOn(result.file, 'Im0', 300)).contents).toEqual((await shownOn(source, 'Im0', 300)).contents);
    expect((await texts(result.file)).slice(0, 2)).toEqual(['Line 0', 'Line 1']);
  });

  test('what a page that was taken out left in the file is not carried along, and that may be enough', async () => {
    const source = await make((doc) => {
      scan(doc, 3);
      // The page goes, and its picture stays in the file with nothing pointing to it.
      doc.removePage(1);
    });
    expect(source.length).toBeGreaterThan(4_500_000);

    const { recode, calls } = codec();
    const result = await run(source, 3_100_000, recode);
    expect(result.size).toBeLessThan(3_010_000);
    // The limit is met without a pixel lost.
    expect(result).toMatchObject({ recoded: 0, failed: 0 });
    expect(calls).toEqual([]);
    for (const index of [0, 1]) expect((await shownOn(result.file, 'Im0', index)).contents).toEqual((await shownOn(source, 'Im0', index)).contents);
  });

  test('the search settles after a few passes, even when nothing it tries helps', async () => {
    const source = await make((doc) => scan(doc, 4));
    // Fewer pixels buy nothing here, so no level tells the search where the limit lies.
    const stubborn: Recode = async ({ components }, { width, height }, quality) => fakeJpeg(width, height, components, quality > FLOOR + 0.01 ? 1_300_000 : 1_000_000);
    const result = await run(source, 3_000_000, stubborn);
    expect(result.passes.length).toBeLessThanOrEqual(6);
    expect(result.size).toBeGreaterThan(4_000_000);
    expect(result.size).toBeLessThan(4_010_000);
    expect(numberOf(await shownOn(result.file, 'Im0'), 'Width')).toBe(595);
  });

  test('every pass says how far it has got', async () => {
    const source = await make((doc) => scan(doc, 3));
    const result = await run(source, 1_000_000, codec().recode);
    expect(result.passes.length).toBeGreaterThan(1);
    for (const [index, pass] of result.passes.entries()) {
      expect(pass.attempt).toBe(index + 1);
      expect(pass.pictures).toBe(3);
      expect(pass.picture).toBeGreaterThanOrEqual(1);
      expect(pass.picture).toBeLessThanOrEqual(3);
    }
    expect(result.passes.at(-1)!.picture).toBe(3);
  });

  test('it stops when told to', async () => {
    const source = await make((doc) => scan(doc, 3));
    const stop = new AbortController();
    const { recode, calls } = codec();
    const stopping: Recode = (...asked) => {
      stop.abort();
      return recode(...asked);
    };
    await expect(run(source, 1_000_000, stopping, { signal: stop.signal })).rejects.toThrow(/abort/i);
    expect(calls).toHaveLength(1);
  });
});

// ------------------------------------------------- how large it is shown

describe('a picture is pressed by how large it is shown', () => {
  const first = async (build: (doc: PDFDocument) => void) => {
    const { recode, calls } = codec();
    await run(await make(build), 1_000_000, recode);
    return calls[0];
  };

  test('a large photo shown small, as in a letter written in Word', async () => {
    const call = await first((doc) => void page(doc, A4, 'q 216 0 0 162 100 500 cm /Im0 Do Q', { Im0: jpeg(doc, 4000, 3000, 2_500_000) }));
    // Three inches wide at 300 dots to an inch.
    expect(call).toMatchObject({ width: 900, height: 675, quality: BEST });
  });

  test('a page as large as the photo on it, as a phone makes them', async () => {
    const call = await first((doc) => void page(doc, [4032, 3024], 'q 4032 0 0 3024 0 0 cm /Im0 Do Q', { Im0: jpeg(doc, 4032, 3024, 2_500_000) }));
    // Not a tenth of its pixels, which 72 dots to an inch of such a page would leave.
    expect(call).toMatchObject({ width: 3400, height: 2550, quality: BEST });
  });

  test('shown small on one page and large on another, it is kept for the large one', async () => {
    const { recode, calls } = codec();
    const source = await make((doc) => {
      const photo = jpeg(doc, 2480, 3508, 2_500_000);
      page(doc, A4, 'q 59 0 0 84 0 0 cm /Im0 Do Q', { Im0: photo });
      page(doc, A4, FULL, { Im0: photo });
    });
    const result = await run(source, 2_000_000, recode);
    expect(calls[0]).toMatchObject({ width: 2480, height: 3508 });
    // One picture in the file, however many pages show it.
    expect(calls).toHaveLength(result.passes.length);
    expect(result.recoded).toBe(1);
    expect((await shownOn(result.file, 'Im0', 0)).contents).toEqual((await shownOn(result.file, 'Im0', 1)).contents);
  });

  test('shown nowhere that can be found, it is taken to fill a sheet', async () => {
    const call = await first((doc) => {
      doc.addPage(A4);
      doc.catalog.set(n('Kept'), jpeg(doc, 4960, 7016, 2_500_000));
    });
    expect(call).toMatchObject({ width: 2480, height: 3508 });
  });
});

// ------------------------------------------------------ what comes out

test('the new picture says its new size and how it is stored, and everything else as before', async () => {
  const source = await make((doc) => {
    const profile = doc.context.register(doc.context.stream(noise(500, 3), { N: 3 }));
    const photo = jpeg(doc, 2400, 1800, 900_000, { ColorSpace: ['ICCBased', profile], Interpolate: true, Intent: 'Perceptual' });
    page(doc, A4, 'q 288 0 0 216 0 0 cm /Im0 Do Q', { Im0: photo });
  });
  const result = await run(source, 30_000, codec().recode);
  const [before, after] = [await shownOn(source, 'Im0'), await shownOn(result.file, 'Im0')];

  // Four inches wide: 1200 pixels at the finest, and fewer for a limit this low.
  const width = numberOf(after, 'Width');
  expect(width).toBeLessThan(1200);
  expect(Math.abs(numberOf(after, 'Height') - (width * 3) / 4)).toBeLessThan(1);
  expect(numberOf(after, 'Length')).toBe(after.contents.length);
  expect(String(after.dict.lookup(n('Filter')))).toBe('/DCTDecode');
  const changed = ['/Width', '/Height', '/Length'];
  expect(entries(after).filter((entry) => !changed.some((key) => entry.startsWith(key)))).toEqual(entries(before).filter((entry) => !changed.some((key) => entry.startsWith(key))));
  // The colours mean what they meant: the profile is the same one.
  const profileOf = (stream: PDFRawStream) => stream.dict.lookup(n('ColorSpace'), PDFArray).lookup(1, PDFRawStream).contents;
  expect(profileOf(after)).toEqual(profileOf(before));
});

test('a grey picture stored without loss becomes a grey JPEG in the same colour space', async () => {
  const [width, height] = [600, 400];
  // A page of grain with a slope across it, kept the way a PNG keeps its rows.
  const grain = noise(width * height, 5);
  const samples = new Uint8Array(width * height).map((_, at) => 60 + Math.floor(((at % width) / width) * 120) + (grain[at]! >> 4));
  const rows = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) {
    rows[y * (width + 1)] = 2; // Each sample as its difference from the one above.
    for (let x = 0; x < width; x++) rows[y * (width + 1) + 1 + x] = samples[y * width + x]! - (y > 0 ? samples[(y - 1) * width + x]! : 0);
  }
  const profileBytes = noise(400, 9);
  const source = await make((doc) => {
    const profile = doc.context.register(doc.context.stream(profileBytes, { N: 1 }));
    const scanned = picture(doc, deflateSync(rows), {
      Width: width, Height: height, ColorSpace: ['ICCBased', profile], Filter: 'FlateDecode', DecodeParms: { Predictor: 15, Colors: 1, Columns: width },
    });
    page(doc, A4, 'q 144 0 0 96 0 0 cm /Im0 Do Q', { Im0: scanned });
  });
  const shrunk = (size: { width: number; height: number }) => new Uint8Array(size.width * size.height).map((_, at) => {
    const [x, y] = [at % size.width, Math.floor(at / size.width)];
    return samples[Math.floor((y * height) / size.height) * width + Math.floor((x * width) / size.width)]!;
  });
  const seen: string[] = [];
  const real: Recode = async (pixels, size, quality) => {
    seen.push(`${pixels.form} ${pixels.components}`);
    expect(pixels.bytes).toEqual(samples);
    return encodeJpeg(shrunk(size), size.width, size.height, 1, quality);
  };
  const result = await run(source, 12_000, real);
  const after = await shownOn(result.file, 'Im0');

  expect(new Set(seen)).toEqual(new Set(['samples 1']));
  expect(result.size).toBeLessThanOrEqual(12_000);
  expect(String(after.dict.lookup(n('Filter')))).toBe('/DCTDecode');
  expect(after.dict.has(n('DecodeParms'))).toBe(false);
  const space = after.dict.lookup(n('ColorSpace'));
  expect(String(space)).toMatch(/^\[ \/ICCBased \d+ 0 R \]$/);
  const profile = (await PDFDocument.load(result.file)).context.enumerateIndirectObjects().map(([, object]) => object)
    .find((object): object is PDFRawStream => object instanceof PDFRawStream && String(object.dict.lookup(n('N'))) === '1');
  expect(profile?.contents).toEqual(profileBytes);

  // And it is a picture a reader can open, of what was there before.
  const image = new JpegImage();
  image.parse(after.contents);
  const size = { width: numberOf(after, 'Width'), height: numberOf(after, 'Height') };
  expect([image.width, image.height, image.numComponents]).toEqual([size.width, size.height, 1]);
  expect(size.width).toBeLessThan(width);
  const decoded: Uint8Array = image.getData({ ...size, forceRGB: false, isSourcePDF: true });
  const wanted = shrunk(size);
  const apart = decoded.reduce((sum, value, at) => sum + Math.abs(value - wanted[at]!), 0) / decoded.length;
  expect(apart).toBeLessThan(4);
});

test('notes inside a JPEG reach neither the codec nor the new file', async () => {
  const note = (marker: number, text: string) => [marker, ...[...text].map((char) => char.charCodeAt(0))];
  const has = (bytes: Uint8Array, text: string) => Buffer.from(bytes.subarray(0, 400)).toString('latin1').includes(text);
  const source = await make((doc) => {
    const photo = picture(doc, fakeJpeg(2480, 3508, 3, 1_500_000, [note(0xe1, 'Exif\0\0held sideways'), note(0xe2, 'ICC_PROFILE\0wide')]), {
      Width: 2480, Height: 3508, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode',
    });
    page(doc, A4, FULL, { Im0: photo });
  });
  expect(has((await shownOn(source, 'Im0')).contents, 'held sideways')).toBe(true);

  let given: Uint8Array | null = null;
  const noting: Recode = async (pixels, { width, height }) => {
    given = pixels.bytes;
    // A browser adds a colour profile of its own to what it writes.
    return fakeJpeg(width, height, 3, 400_000, [note(0xe2, 'ICC_PROFILE\0the screen')]);
  };
  const result = await run(source, 1_000_000, noting);
  expect(has(given!, 'held sideways')).toBe(false);
  expect(has(given!, 'ICC_PROFILE')).toBe(false);
  expect(given!.length).toBe(1_500_000 - 2 * 4 - 'Exif\0\0held sideways'.length - 'ICC_PROFILE\0wide'.length);
  expect(result.recoded).toBe(1);
  expect(has((await shownOn(result.file, 'Im0')).contents, 'ICC_PROFILE')).toBe(false);
});

describe('a locked file', () => {
  // Locked against changes only, or against opening, and written the loose way or the packed way.
  test.each([['', false], ['secret', false], ['', true], ['secret', true]])('locked with "%s", packed: %s, comes out whole and open', async (password, packed) => {
    const doc = await PDFDocument.create();
    doc.addPage(A4).drawText('Locked away', { x: 40, y: 780 });
    scan(doc, 2);
    doc.encrypt({ ownerPassword: 'owner', userPassword: password });
    const source = await doc.save({ useObjectStreams: packed });
    await expect(PDFDocument.load(source)).rejects.toThrow();

    const result = await run(source, 800_000, codec().recode, { password });
    expect(result.size).toBeLessThanOrEqual(800_000);
    expect(result.recoded).toBe(2);
    expect(await texts(result.file)).toEqual(['Locked away', '', '']);
    // Nothing in the new file says that it is locked, not even what the old one left behind in it.
    expect((await PDFDocument.load(result.file)).isEncrypted).toBe(false);
    expect(Buffer.from(result.file).toString('latin1')).not.toContain('/Encrypt');
  });

  // What a program built on this library makes of a locked file. Every reader opens it, and the
  // library takes it for locked, by the old list of contents that was written into it again.
  test.each([[''], ['secret']])('unlocked by another program that left the lock "%s" written in it, is worked on as the open file it is', async (password) => {
    const locked = await PDFDocument.create();
    locked.setTitle('Still named');
    locked.addPage(A4).drawText('Locked away', { x: 40, y: 780 });
    scan(locked, 2);
    locked.encrypt({ ownerPassword: 'owner', userPassword: password });
    const unlocked = await PDFDocument.load(await locked.save(), { password, updateMetadata: false });
    const source = await unlocked.save({ updateFieldAppearances: false });
    await expect(PDFDocument.load(source)).rejects.toThrow('encrypted');
    expect(await texts(source)).toEqual(['Locked away', '', '']);

    const result = await run(source, 800_000, codec().recode);
    expect(result.size).toBeLessThanOrEqual(800_000);
    expect(result.recoded).toBe(2);
    expect(await texts(result.file)).toEqual(['Locked away', '', '']);
    const made = await PDFDocument.load(result.file);
    expect(made.isEncrypted).toBe(false);
    // The other program lost the title: it is in there, but nothing leads to it, and no reader shows it.
    expect(made.getTitle()).toBeUndefined();
    expect(Buffer.from(result.file).toString('latin1')).not.toContain('/Encrypt');
  });
});
