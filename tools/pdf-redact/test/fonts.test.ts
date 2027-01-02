// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { changedPages } from '@jackofsome/pdf/changed';
import { PageCopier } from '@jackofsome/pdf/copy';
import { expect, test, vi } from 'vitest';
import { stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { CFF_PROGRAMS } from '../../../packages/pdf/test/cff.ts';
import { advanceOf, descriptor, document, hex, inOrder, lookup, packed, PROGRAMS, toUnicode, trueType } from '../../../packages/pdf/test/fonts.ts';
import { TYPE1_PROGRAMS } from '../../../packages/pdf/test/type1.ts';
import { loadOriginal, redact } from '../src/engine/redact.ts';
import { openPdf } from '../src/open.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

/** The smallest valid JPEG header is enough: only its size is read here. A real picture is drawn in the browser. */
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);

/** What two documents say on the first page, which becomes a picture, and what both of them say on the second one. */
const [COVERED, STAYS] = [['Мартин Желев 0887 315 946', 'Ева Захариева-Цонева 0899 120 475'], 'Опит Езици Препоръки 2019 CV'];

/** The new file, whether the page that stays looks as it did, and which pages have a font that still tells what was covered. */
async function redacted(bytes: Uint8Array): Promise<{ made: Uint8Array; isChanged: boolean; telling: number[] }> {
  const opened = await openPdf(new File([new Uint8Array(bytes)], 'cv.pdf', { type: 'application/pdf' }));
  opened.close();
  const { width, height } = opened.pages[0]!;
  const original = await loadOriginal({ ...opened, pages: opened.refs });
  let telling: number[] = [];
  const made = await redact(original, new Map([[0, { width, height, parts: [{ x: 0, y: 0, width, height, bytes: JPEG }] }]]), ({ fontTellsOn }) => (telling = fontTellsOn));
  return { made, isChanged: (await changedPages(opened, made, [1])).length > 0, telling };
}

/** The letters that the fonts of a file say they have, in the order in which they say it. */
async function spelled(file: Uint8Array): Promise<string> {
  const { context } = await PDFDocument.load(file);
  const streams = context.enumerateIndirectObjects().flatMap(([, object]) => (object instanceof PDFRawStream && !object.dict.has(PDFName.of('Subtype')) ? [object] : []));
  return streams.map((stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')).flatMap((text) => text.split(/beginbfchar|endbfchar/).filter((_, index) => index % 2 === 1))
    .flatMap((list) => [...list.matchAll(/<[\da-f]+> <([\da-f]+)>/gi)].map(([, code]) => Buffer.from(code!, 'hex').swap16().toString('utf16le'))).join('');
}

test.each([
  ...Object.entries({ ...PROGRAMS, ...CFF_PROGRAMS, ...TYPE1_PROGRAMS }).map(([name, write]) => [name, write, COVERED, STAYS] as const),
  // A font of so many letters comes in parts, and what each of them is called depends on the ones before it.
  ['Chrome in Chinese', PROGRAMS.Chrome!, ['王小明 身份证 🦊', '李秀英 护照号'], '第二页保持不变 2019 👍'] as const,
  // After this text the letters are numbered already as they will be.
  ['macOS with the same words before', PROGRAMS.macOS!, ['Опит', 'Мартин'], 'Опит'] as const,
])('two documents by %s that differ only in what is covered give the same new file', async (_, write, covered, stays) => {
  const [one, other] = await Promise.all(covered.map((text) => redacted(write([text, stays]))));
  expect([...(await spelled(one!.made))].filter((letter) => !stays.includes(letter)), 'letters that are only on the other page').toEqual([]);
  expect(Buffer.compare(one!.made, other!.made)).toBe(0);
  expect([one, other].map((file) => [file!.isChanged, file!.telling])).toEqual([[false, []], [false, []]]);
});

test('where a font has to stay as it was, the page with it is named', async () => {
  // Nobody can say how many bytes each letter has here: that is in a list of its own. But the font says how wide the letters are.
  const { telling } = await redacted(document(['BT /F1 12 Tf 50 700 Td <4e00> Tj ET', 'BT /F1 12 Tf 50 700 Td <4e01> Tj ET'], '/F1 20 0 R', {
    20: '<< /Type /Font /Subtype /Type0 /BaseFont /Own /Encoding /UniGB-UCS2-H /DescendantFonts [21 0 R] >>',
    21: '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /Own /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> /FontDescriptor 22 0 R /W [4162 [1000 990]] >>',
    22: '<< /Type /FontDescriptor /FontName /Own /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>',
  }));
  expect(telling).toEqual([1]);
});

/** Letters that are in a font, and nobody has typed them yet. */
const MORE = 'ABC';
/** A page with a field that is filled in with this text, in a font called F1 that has only the letters of this file, and those. */
function filledIn(text: string): Uint8Array {
  const letters = inOrder([text, MORE]);
  const codeOf = (letter: string) => letters.indexOf(letter) + 1;
  const says = `BT /F1 12 Tf 5 5 Td <${Array.from(text, (letter) => hex(codeOf(letter), 2)).join('')}> Tj ET`;
  return document([says], '/F1 20 0 R', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [30 0 R] /DR << /Font << /F1 20 0 R >> >> >> >>',
    3: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /Font << /F1 20 0 R >> >> /Annots [30 0 R] >>',
    20: `<< /Type /Font /Subtype /TrueType /BaseFont /AAAAAA+Own /FirstChar 1 /LastChar ${letters.length} /Widths [${letters.map(advanceOf).join(' ')}] /FontDescriptor 21 0 R /ToUnicode 23 0 R >>`,
    21: descriptor('AAAAAA+Own', 4, '/FontFile2 22 0 R'),
    22: packed(trueType(letters, { cmap: lookup(letters.map(codeOf)) })),
    23: toUnicode(letters, codeOf, 2),
    30: '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (x) /Rect [50 600 300 640] /F 4 /DA (/F1 12 Tf 0 g) /AP << /N 31 0 R >> >>',
    31: stream(says, '/Type /XObject /Subtype /Form /BBox [0 0 250 40] /Resources << /Font << /F1 20 0 R >> >>'),
  });
}

/** Two filled forms in one file, as pdf-pages puts them there. */
async function together(...files: Uint8Array[]): Promise<Uint8Array> {
  const result = await PDFDocument.create();
  const copier = new PageCopier(result);
  for (const file of files) for (const page of copier.copy(await PDFDocument.load(file), [0])) result.addPage(page);
  copier.finish();
  return result.save({ updateFieldAppearances: false });
}

test('a form is filled in in its own font after the page of another one was covered, and that one leaves nothing behind', async () => {
  const [one, other] = await Promise.all(COVERED.map(async (text) => redacted(await together(filledIn(text), filledIn(STAYS)))));
  const doc = await PDFDocument.load(one!.made);
  const form = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict);
  const style = form.lookup(PDFName.of('Fields'), PDFArray).lookup(0, PDFDict).lookup(PDFName.of('DA'), PDFHexString).decodeText();
  // The one of the first form is called F1 as well.
  expect(style).toBe('/F1_2 12 Tf 0 g');
  const fonts = form.lookup(PDFName.of('DR'), PDFDict).lookup(PDFName.of('Font'), PDFDict);
  expect(fonts.keys().map(String)).toEqual(['/F1_2']);
  const letters = inOrder([STAYS, MORE]);
  expect(String(fonts.lookup(PDFName.of('F1_2'), PDFDict).lookup(PDFName.of('Widths')))).toBe(`[ ${letters.map(advanceOf).join(' ')} ]`);
  expect(await spelled(one!.made)).toBe(letters.join(''));
  expect(Buffer.compare(one!.made, other!.made)).toBe(0);
  expect([one, other].map((file) => [file!.isChanged, file!.telling])).toEqual([[false, []], [false, []]]);
});
