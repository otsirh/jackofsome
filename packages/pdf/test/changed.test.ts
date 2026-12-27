import { PDFDocument } from '@cantoo/pdf-lib';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { describe, expect, test, vi } from 'vitest';
import { grain, jpeg } from '../../e2e/src/samples/pictures.ts';
import { rawPages, rawPdf, stream, type RawOptions } from '../../e2e/src/samples/rawPdf.ts';
import { bareJpeg } from '../../image/src/jpeg.ts';
import { changedPages } from '../src/changed.ts';
import { openPlainly, type PageRef } from '../src/open.ts';
import { shownIn, TOLD_APART } from '../src/shown.ts';
import { withSwatches } from '../src/swatches.ts';
import { load, save } from '../src/write.ts';
import { damaged, repeated, written } from './damaged.ts';
import { locked, TEXT } from './locked.ts';
import { versions } from './versions.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

type Objects = NonNullable<Parameters<typeof written>[0]>;

const text = (words: string, before = '') => stream(`${before} BT /F1 18 Tf 60 700 Td (${words}) Tj ET`);
/** The second page of the three, which has these things to draw with, and says this besides. */
const second = (resources: string, more = '/MediaBox [0 0 595 842]') =>
  `<< /Type /Page /Parent 2 0 R /Contents 7 0 R /Resources << /Font << /F1 9 0 R >> ${resources} >> ${more} >>`;

/** What the second page of a file draws, with what, and the objects for it. */
const drawing = (content: string, resources: string, objects: Objects = {}): Objects => ({ 4: second(resources), 7: stream(content), ...objects });

/** A picture as wide as it is high, with these dots. */
function picture(dots: Uint8Array, says = '/ColorSpace /DeviceGray', bits = 8) {
  const side = Math.sqrt((dots.length * 8) / bits);
  return stream(deflateSync(dots), `/Type /XObject /Subtype /Image /Width ${side} /Height ${side} /BitsPerComponent ${bits} /Filter /FlateDecode ${says}`);
}
/** Dots of every kind, in no order, so that they take room also when they are packed. The last one can be another one. */
function dots(side: number, last = 0): Uint8Array {
  let state = 1;
  return Uint8Array.from({ length: side ** 2 }, () => (state = (state * 48271) % 0x7fffffff) >>> 8).with(-1, last);
}
/** Dots that are the numbers of 256 colours, of which one can be another one. */
const coloured = (colour: number) => `/ColorSpace [/Indexed /DeviceRGB 255 <${Buffer.from(dots(16).with(230, colour)).toString('hex').repeat(3)}>]`;
const shown = (...objects: Parameters<typeof picture>[]): Objects => drawing('100 0 0 100 60 500 cm /X Do', '/XObject << /X 10 0 R >>',
  Object.fromEntries(objects.map((given, index) => [10 + index, picture(...given)])));

/** The letter A in this font. */
const inFont = (font: string): Objects => ({ 4: second('').replace('9 0 R', '10 0 R'), 7: text('A'), 10: font });
/** A font whose lines are in the file. Nothing else tells that they are bold. */
const embedded = (font: string): Objects => {
  const file = readFileSync(new URL(`../../../node_modules/pdfjs-dist/standard_fonts/${font}.ttf`, import.meta.url));
  return {
    ...inFont('<< /Type /Font /Subtype /TrueType /BaseFont /Own /Encoding /WinAnsiEncoding /FirstChar 65 /LastChar 65 /Widths [700] /FontDescriptor 11 0 R >>'),
    11: '<< /Type /FontDescriptor /FontName /Own /Flags 32 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 12 0 R >>',
    12: stream(deflateSync(file), `/Filter /FlateDecode /Length1 ${file.length}`),
  };
};
/** A font in which this draws the letter. */
const ofCommands = (letter: string): Objects => ({
  ...inFont('<< /Type /Font /Subtype /Type3 /FontBBox [0 0 900 900] /FontMatrix [.001 0 0 .001 0 0] /FirstChar 65 /LastChar 65 /Widths [900] /Encoding << /Differences [65 /a] >> /CharProcs << /a 11 0 R >> >>'),
  11: stream(`900 0 0 0 900 900 d1 ${letter}`),
});

const shading = (colour: string) => `<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 0 99 0] /Function << /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [${colour}] /N 1 >> >>`;
const painted = (pattern: Objects[number]) => drawing('/Pattern cs /P scn 0 0 99 99 re f', '/Pattern << /P 10 0 R >>', { 10: pattern });
const tiled = (content: string) => painted(stream(content, '/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 9 9] /XStep 9 /YStep 9 /Resources << >>'));

/** What lies on the second page: notes and fields, the first of them at the bottom. */
const noted = (...notes: string[]): Objects => ({
  4: second('', `/MediaBox [0 0 595 842] /Annots [${notes.map((_, index) => `${20 + index} 0 R`).join(' ')}]`),
  10: stream('1 0 0 rg 0 0 50 50 re f', '/Type /XObject /Subtype /Form /BBox [0 0 50 50]'),
  11: stream('0 0 1 rg 0 0 50 50 re f', '/Type /XObject /Subtype /Form /BBox [0 0 50 50]'),
  ...Object.fromEntries(notes.map((note, index) => [20 + index, `<< /Type /Annot /F 4 ${note} >>`])),
});
const stamp = (look: number, left: number, more = '') => `/Subtype /Stamp /Rect [${left} 100 ${left + 50} 150] /AP << /N ${look} 0 R >> ${more}`;
const field = (value: string) => `/Subtype /Widget /FT /Tx /T (field) /V (${value}) /Rect [100 100 200 120] /DA (/Helv 9 Tf 0 g)`;

const layered = (hidden: string): Objects => ({
  1: `<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [10 0 R] /D << /OFF [${hidden}] >> >> >>`, 10: '<< /Type /OCG /Name (Layer) >>',
  ...drawing('/OC /L BDC 0 0 99 99 re f EMC', '/Properties << /L 10 0 R >>'),
});

/** Two files each. The second page of the one shows something else than that of the other, and all else is the same. */
const DIFFERENT: [what: string, one: Objects, other: Objects][] = [
  ['a letter', { 7: text('Second') }, { 7: text('Secand') }],
  ['the place of a line', { 7: text('Second') }, { 7: text('Second', '1 0 0 1 0 -9 cm') }],
  ['the colour of the letters', { 7: text('Second') }, { 7: text('Second', '1 0 0 rg') }],
  ['how much can be seen through something', drawing('/G gs 0 0 9 9 re f', '/ExtGState << /G << /ca .5 >> >>'), drawing('/G gs 0 0 9 9 re f', '/ExtGState << /G << /ca .6 >> >>')],
  ['a font that is not in the file', inFont('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'), inFont('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>')],
  ['the lines of the letters', embedded('LiberationSans-Regular'), embedded('LiberationSans-Bold')],
  ['how a letter is drawn', ofCommands('0 0 500 500 re f'), ofCommands('0 0 500 501 re f')],
  ['a dot of a picture', shown([dots(100, 1)]), shown([dots(100, 2)])],
  ['a dot of a small picture', shown([dots(3, 1)]), shown([dots(3, 2)])],
  ['a dot of a picture in black and white', shown([dots(100, 1).subarray(0, 1250), undefined, 1]), shown([dots(100, 1).subarray(0, 1250).with(1249, 77), undefined, 1])],
  ['one of the colours of a picture', shown([dots(100), coloured(1)]), shown([dots(100), coloured(2)])],
  // A swatch does not have every colour, so it cannot show this.
  ['which colours of a picture are see-through', shown([dots(100), '/ColorSpace /DeviceGray /Mask [0 9]']), shown([dots(100), '/ColorSpace /DeviceGray /Mask [0 8]'])],
  ['which way round the dots of a picture are', shown([dots(100), '/ColorSpace /DeviceGray /Decode [0 1]']), shown([dots(100), '/ColorSpace /DeviceGray /Decode [1 0]'])],
  // The one that says this can be small, or large, and the picture itself as well.
  ...[[100, 90], [100, 9], [9, 90]].map(([side, other]): (typeof DIFFERENT)[number] => {
    const masked = (last: number) => shown([dots(side!), '/ColorSpace /DeviceGray /SMask 11 0 R'], [dots(other!, last)]);
    return [`where a picture is see-through, ${side} dots wide, and ${other} dots say it`, masked(1), masked(2)];
  }),
  ['the colours of a pattern', painted(`<< /PatternType 2 /Shading ${shading('0 0 1')} >>`), painted(`<< /PatternType 2 /Shading ${shading('0 1 0')} >>`)],
  ['what a pattern repeats', tiled('1 0 0 rg 0 0 5 5 re f'), tiled('1 0 0 rg 0 0 5 6 re f')],
  ['whether a layer is shown', layered(''), layered('10 0 R')],
  ['how high the page is', {}, { 4: second('', '/MediaBox [0 0 595 841]') }],
  ['which way up the page is', {}, { 4: second('', '/MediaBox [0 0 595 842] /Rotate 180') }],
  ['the look of a note', noted(stamp(10, 100)), noted(stamp(11, 100))],
  ['the place of a note', noted(stamp(10, 100)), noted(stamp(10, 101))],
  ['whether there is a note', noted(stamp(10, 100), stamp(11, 200)), noted(stamp(10, 100))],
  ['which note lies on top of the other', noted(stamp(10, 100), stamp(11, 120)), noted(stamp(11, 120), stamp(10, 100))],
  ['what a note says', noted(stamp(10, 100, '/Contents (One)')), noted(stamp(10, 100, '/Contents (Two)'))],
  ['what a field says', noted(field('One')), noted(field('Two'))],
  ['how what a field says is to be drawn', noted(field('One')), noted(field('One').replace('9 Tf', '12 Tf'))],
  ['where a link leads', ...(['one', 'two'].map((page) => noted(`/Subtype /Link /Rect [9 9 99 99] /A << /S /URI /URI (https://example.com/${page}) >>`)) as [Objects, Objects])],
];

const changed = (original: Uint8Array, made: Uint8Array, password: string | null = null) => changedPages({ bytes: original, password }, made, [0, 1, 2]);

describe('a page that shows something else in the new file is found', () => {
  test.each(DIFFERENT)('another one is %s', async (_, one, other) => {
    expect(await changed(written(one), written(other))).toEqual([1]);
    expect(await changed(written(other), written(one))).toEqual([1]);
  });

  test('also if nobody can read it, or it is not there', async () => {
    const unread = written({ 4: second('').replace('/Resources <<', '/Resources 10 0 R /Other <<'), 10: '<< /Font << /F1 9 0 R >> ) >>' });
    expect(await changed(written(), unread)).toEqual([1]);
    expect(await changed(unread, written())).toEqual([1]);
    // There is nothing to choose between two of these.
    expect(await changed(unread, unread)).toEqual([]);
    expect(await changed(written(), written({ 2: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>' }))).toEqual([2]);
  });

  test('also if the file is locked', async () => {
    const [user, owner] = [Buffer.from('secret'), Buffer.from('owner')];
    const file = locked({ revision: 4, user, owner });
    const right = await save(await load(file, 'secret'));
    expect(await changedPages({ bytes: file, password: 'secret' }, right, [0])).toEqual([]);
    const wrong = await PDFDocument.create();
    wrong.addPage([595, 842]).drawText(TEXT, { x: 60, y: 750, size: 18 });
    expect(await changedPages({ bytes: file, password: 'secret' }, await wrong.save(), [0])).toEqual([0]);
  });

  /** This is what it is for: it finds what the reading of the list of contents is there to prevent, and does not rely on that. */
  test('when pdf-lib reads a file by itself, and takes a version of an object that was not shown', async () => {
    const texts = async (file: Uint8Array) => {
      const doc = await getDocument({ data: file.slice(), verbosity: 0 }).promise;
      return Promise.all([1, 2, 3].map(async (number) => {
        const { items } = await (await doc.getPage(number)).getTextContent();
        return items.map((item) => ('str' in item ? item.str : '')).join('');
      }).map((page) => page.catch(() => null)));
    };
    let wrong = 0;
    for (const [what, file, right] of versions) {
      const made = await PDFDocument.load(file).then((doc) => doc.save()).catch(() => null);
      // Some it cannot read at all, and then there is no new file.
      if (!made) continue;
      const others = (await texts(made)).flatMap((text, index) => (text === right[index] ? [] : [index]));
      // It may find more: the same letters in a font that has got lost.
      expect(await changed(file, made), what).toEqual(expect.arrayContaining(others));
      if (others.length > 0) wrong++;
    }
    expect(wrong).toBeGreaterThan(15);
  });
});

describe('a page that shows the same in the new file is not taken for another one', () => {
  const files = [...DIFFERENT.map(([what, one]) => [`it is about ${what}`, written(one)] as const), ...[...damaged, ...versions].map(([what, file]) => [what, file] as const)];
  test.each(files)('when %s, and it was saved', async (_, file) => {
    const doc = await getDocument({ data: file.slice(), verbosity: 0 }).promise;
    const pages = await Promise.all(Array.from({ length: doc.numPages }, async (_, index) => (await doc.getPage(index + 1)).ref));
    expect(await changedPages({ bytes: file, password: null }, await save(await load(file, null, { pages })), [...pages.keys()])).toEqual([]);
  });

  test.each<[string, Objects, Objects]>([
    ['the numbers of the objects', {}, { 4: second('').replace('9 0 R', '30 0 R'), 30: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' }],
    ['the names of the fonts', {}, { 4: second('').replace('/F1', '/F2'), 7: stream(' BT /F2 18 Tf 60 700 Td (Second) Tj ET') }],
    ['how the dots of a picture are packed', shown([dots(100)]), {
      ...shown([dots(100)]), 10: stream(dots(100), '/Type /XObject /Subtype /Image /Width 100 /Height 100 /BitsPerComponent 8 /ColorSpace /DeviceGray'),
    }],
    ['the order of notes that do not lie on one another', noted(stamp(10, 100), stamp(11, 200)), noted(stamp(11, 200), stamp(10, 100))],
  ])('when only this is another one: %s', async (_, one, other) => {
    expect(await changed(written(one), written(other))).toEqual([]);
  });
});

test('only the pages that are asked about are looked at, and the files stay as they were', async () => {
  const [one, other] = [written(), written({ 6: text('Another'), 7: text('Another') })];
  const [before, after] = [one.slice(), other.slice()];
  expect(await changedPages({ bytes: one, password: null }, other, [1, 2])).toEqual([1]);
  expect(await changedPages({ bytes: one, password: null }, other, [])).toEqual([]);
  expect([one, other]).toEqual([before, after]);
});

test('it stops as soon as nobody waits for it any more', async () => {
  const leaving = new AbortController();
  const looking = changedPages({ bytes: written(), password: null }, written(), [0, 1, 2], leaving.signal);
  leaving.abort();
  await expect(looking).rejects.toBe(leaving.signal.reason);
});

test('a page that is in the file twice is the same in both places, also if only the second one is asked about', async () => {
  const [, file, { length }] = repeated;
  const { doc, close } = await openPlainly(file.slice(), null, {});
  const pages: PageRef[] = [];
  while (pages.length < length) pages.push((await doc.getPage(pages.length + 1)).ref);
  close();
  // In the copy each place has a page of its own.
  const made = await save(await load(file, null, { pages }));
  expect(await changedPages({ bytes: file, password: null }, made, [0, 2, 4])).toEqual([]);
});

describe('a large picture is not unpacked, for that would take too long', () => {
  /** What pdf.js is given to draw in the place of a picture of these dots. */
  const swatch = async (bytes: Uint8Array, says: string, lock?: RawOptions['lock']) => {
    const { bytes: file } = rawPdf('picture.pdf', {
      ...rawPages(['']), 3: '<< /XObject << /X 6 0 R >> >>', 5: stream('/X Do'), 6: stream(bytes, `/Type /XObject /Subtype /Image /Width 2480 /Height 3508 ${says}`),
    }, { lock });
    const doc = await getDocument({ data: withSwatches(file, await load(file, lock ? '' : null)), ...TOLD_APART, verbosity: 0 }).promise;
    const page = await doc.getPage(1);
    const { fnArray, argsArray } = await page.getOperatorList();
    const [given] = argsArray[fnArray.findIndex((command) => command === OPS.paintImageXObject || command === OPS.paintImageMaskXObject)] as [string | { data: string }];
    return new Promise((resolve) => page.objs.get(typeof given === 'string' ? given : given.data, resolve));
  };

  // Nothing here can be unpacked, and that makes no difference.
  test.each(['/DCTDecode', '/FlateDecode', '[/FlateDecode /DCTDecode]', '/JPXDecode', '/JBIG2Decode', '/CCITTFaxDecode'])('however it is packed: %s', async (filter) => {
    for (const says of ['/ColorSpace /DeviceRGB /BitsPerComponent 8', '/ImageMask true /BitsPerComponent 1']) {
      expect(await swatch(dots(50), `/Filter ${filter} ${says}`)).toMatchObject({ width: 64, height: 8 });
    }
    // Only these two say themselves what their dots are made of.
    if (/JPX|JBIG2/.test(filter)) expect(await swatch(dots(50), `/Filter ${filter}`)).toMatchObject({ width: 64, height: 8 });
  });

  test('but one is left as it is if it says by a short name how it is packed, for pdf.js would go by that and not by what a swatch says', async () => {
    const { bytes: file } = rawPdf('picture.pdf', {
      ...rawPages(['']), 3: '<< /XObject << /X 6 0 R >> >>', 5: stream('/X Do'),
      6: stream(dots(50), '/Type /XObject /Subtype /Image /Width 2480 /Height 3508 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /ASCIIHexDecode /F /FlateDecode'),
    });
    expect(withSwatches(file, await load(file, null))).toEqual(file);
  });

  test.each([2, 3, 4, 5] as const)('however the file is locked: revision %i', async (revision) => {
    const says = '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode';
    expect(await swatch(dots(50), says, { revision, user: '' })).toEqual(await swatch(dots(50), says));
    expect(await swatch(dots(50, 1), says, { revision, user: '' })).not.toEqual(await swatch(dots(50), says));
  });

  test('and the notes of the camera in it, which are left out of the new file, are none of its dots', async () => {
    const photo = jpeg('photo.jpg', 100, 100, grain, { camera: 'Camera' }).bytes;
    const says = '/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode';
    const [before, after] = [await swatch(photo, says), await swatch(bareJpeg(photo)!, says)];
    expect(after).toEqual(before);
    expect(await swatch(photo.with(-9, 0), says)).not.toEqual(before);
  });
});

test('if there is no room to read a page, nothing is said about it', async () => {
  const doc = (error: object) => ({ getOptionalContentConfig: async () => null, getPage: async () => Promise.reject(error) }) as unknown as Parameters<typeof shownIn>[0];
  const failed = { name: 'UnknownErrorException', message: 'Array buffer allocation failed', details: 'RangeError: Array buffer allocation failed' };
  await expect((await shownIn(doc(failed)))(0)).rejects.toBe(failed);
  expect(await (await shownIn(doc({ name: 'UnknownErrorException', message: 'Page dictionary kid is invalid.' })))(0)).toBeNull();
});

test('of a picture that the browser has unpacked and does not tell the dots of, it is not said that it is the same', async () => {
  const doc = await getDocument({ data: written(), ...TOLD_APART, verbosity: 0 }).promise;
  class VideoFrame {}
  const page = await doc.getPage(1);
  page.getOperatorList = async () => ({ fnArray: [OPS.paintInlineImageXObject], argsArray: [[{ width: 9, height: 9, bitmap: new VideoFrame() }]], lastChunk: true });
  await expect((await shownIn(doc))(0)).rejects.toThrow('VideoFrame');
});
