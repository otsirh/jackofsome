// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from '@cantoo/pdf-lib';
import { changedPages } from '@jackofsome/pdf/changed';
import { expect, test, vi } from 'vitest';
import { stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { CFF_PROGRAMS } from '../../../packages/pdf/test/cff.ts';
import { advanceOf, descriptor, document, filledIn, inOrder, lookup, MORE, packed, PROGRAMS, spelled, trueType } from '../../../packages/pdf/test/fonts.ts';
import { TYPE1_PROGRAMS } from '../../../packages/pdf/test/type1.ts';
import { StillThereError } from '../src/engine/pages.ts';
import { packedIn, put } from './put.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
// A new file says when it was made.
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T12:00:00Z') });

const ALL = Object.entries({ ...PROGRAMS, ...CFF_PROGRAMS, ...TYPE1_PROGRAMS });
/** What two documents say on the first page, which is left out, and what both of them say on the second one. */
const [LEFT_OUT, STAYS] = [['Мартин Желев 0887 315 946', 'Ева Захариева-Цонева 0899 120 475'], 'Опит Езици Препоръки 2019 CV'];
const FILE = PROGRAMS.LibreOffice!([LEFT_OUT[0]!, STAYS]);

test.each(ALL)('two files by %s that differ only in a page that is left out give the same new file', async (_, write) => {
  const files = LEFT_OUT.map((text) => write([text, STAYS]));
  // The page is there twice. So one of them has the place that it had in its file, and can be compared with it.
  const [one, other] = await Promise.all(files.map((file) => put({ file }, [['file', 1], ['file', 1]])));
  expect(Buffer.compare(one!, other!)).toBe(0);
  expect(await changedPages({ bytes: files[0]!, password: null }, one!, [1])).toEqual([]);
});

test.each(ALL)('a page that was left out of one download is there with all its letters in the next one: %s', async (_, write) => {
  // With nothing packed, whatever is done to a font in its place would be done to the file that is open.
  const doc = await PDFDocument.load(write([LEFT_OUT[0]!, STAYS]));
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream) doc.context.assign(ref, doc.context.stream(decodePDFRawStream(object).decode(), Object.fromEntries(object.dict.entries().filter(([key]) => key !== PDFName.of('Filter')).map(([key, value]) => [key.decodeText(), value]))));
  }
  const file = await doc.save({ useObjectStreams: false });
  const opened = file.slice();
  const both = () => put({ file }, [['file', 0], ['file', 1]]);
  const first = await both();
  const [all, without] = [await packedIn(first), await packedIn(await put({ file }, [['file', 1]]))];
  expect(without.filter((part) => !all.includes(part)), 'what was made anew for the page that stays').not.toEqual([]);
  expect(Buffer.compare(await both(), first)).toBe(0);
  expect(Buffer.compare(file, opened)).toBe(0);
});

test('a file from which nothing is left out keeps its fonts as they are, also beside one that loses a page', async () => {
  const all = await packedIn(FILE);
  expect(await packedIn(await put({ file: FILE }, [['file', 1], ['file', 0], ['file', 1]]))).toEqual(all);
  const beside = await packedIn(await put({ whole: FILE, other: FILE }, [['whole', 0], ['other', 1], ['whole', 1]]));
  const alone = await packedIn(await put({ other: FILE }, [['other', 1]]));
  expect(beside).toEqual([...all, ...alone].sort());
  expect(alone.filter((part) => all.includes(part))).toEqual([]);
});

test('a page that its file lists in two places is not gone when it is left out in one of them', async () => {
  const doc = await PDFDocument.load(FILE);
  const pages = doc.catalog.lookup(PDFName.of('Pages'), PDFDict);
  pages.lookup(PDFName.of('Kids'), PDFArray).push(doc.getPage(0).ref);
  pages.set(PDFName.of('Count'), PDFNumber.of(3));
  const file = await doc.save();
  expect(await packedIn(await put({ file }, [['file', 1], ['file', 2]]))).toEqual(await packedIn(FILE));
  expect(await spelled(await put({ file }, [['file', 0], ['file', 2]]))).toBe(inOrder([LEFT_OUT[0]!]).join(''));
});

test('a form keeps every letter of the font that it is filled in with', async () => {
  const both = await put({ one: filledIn(LEFT_OUT[0]!), other: filledIn(STAYS) }, [['one', 0], ['other', 0]]);
  expect(await spelled(await put({ both }, [['both', 1]]))).toBe(inOrder([STAYS, MORE]).join(''));
});

/** A form with a field on each of its two pages, both filled in with a font that has these letters. Their codes are their places among them. */
function formWith(letters: string[]): Uint8Array {
  const codes = letters.slice(0, 255).map((_, index) => index + 1);
  const page = (field: number, content: number) => `<< /Type /Page /Parent 2 0 R /Contents ${content} 0 R /Annots [${field} 0 R] >>`;
  const field = (name: string) => `<< /Type /Annot /Subtype /Widget /FT /Tx /T (${name}) /V (A) /Rect [50 600 300 640] /F 4 /DA (/F1 12 Tf 0 g) /AP << /N 32 0 R >> >>`;
  return document(['', ''], '', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [30 0 R 31 0 R] /DR << /Font << /F1 20 0 R >> >> >> >>', 3: page(30, 4), 5: page(31, 6),
    20: `<< /Type /Font /Subtype /TrueType /BaseFont /Own /FirstChar 1 /LastChar ${codes.length} /Widths [${letters.slice(0, 255).map(advanceOf).join(' ')}] /FontDescriptor 21 0 R >>`,
    21: descriptor('Own', 4, '/FontFile2 22 0 R'), 22: packed(trueType(letters, { cmap: lookup(codes) })),
    30: field('one'), 31: field('two'),
    32: stream('BT /F1 12 Tf 5 5 Td <01> Tj ET', '/Type /XObject /Subtype /Form /BBox [0 0 250 40] /Resources << /Font << /F1 20 0 R >> >>'),
  });
}

test('a form is asked about only if the font for its fields may have been cut down to the letters of the page that is gone', async () => {
  const all = formWith(Array.from({ length: 300 }, (_, index) => String.fromCodePoint(0x400 + index)));
  expect(await packedIn(all)).toEqual(expect.arrayContaining(await packedIn(await put({ all }, [['all', 0]]))));
  await expect(put({ few: formWith([...'ABC']) }, [['few', 0]])).rejects.toMatchObject({ pages: [{ index: 0 }] });
});

/** The smallest valid JPEG header is enough: only its size is read here. */
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);

test('where a font has to stay whole, its pages are named before the file is handed over, if a page that is gone was written in it', async () => {
  // Nobody can say how many bytes each letter has here: that is in a list of its own. But the font says how wide the letters are.
  const says = (code: string) => `BT /F1 12 Tf 50 700 Td <${code}> Tj ET`;
  const file = document([says('4e00'), says('4e01'), '0 0 9 9 re f'], '/F1 20 0 R', {
    20: '<< /Type /Font /Subtype /Type0 /BaseFont /Own /Encoding /UniGB-UCS2-H /DescendantFonts [21 0 R] >>',
    21: '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /Own /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor 22 0 R /W [4162 [1000 990]] >>',
    22: descriptor('Own', 4, ''),
  });
  const error = await put({ file }, [['file', 2], ['file', 1]]).catch((error: unknown) => error) as StillThereError;
  expect(error).toBeInstanceOf(StillThereError);
  expect(error.pages.map(({ index }) => index)).toEqual([1]);
  // A page that is there as a picture is not gone: everybody can see what it says.
  const picture = { bytes: JPEG, width: 595, height: 842 };
  await expect(put({ file }, [['file', 0], ['file', 1]], new Map([['0', picture]]))).resolves.toBeInstanceOf(Uint8Array);
  await expect(put({ file }, [['file', 1]], new Map([['0', picture]]))).resolves.toBeInstanceOf(Uint8Array);
});
