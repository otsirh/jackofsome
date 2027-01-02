import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import { describe, expect, onTestFinished, test } from 'vitest';
import { outsideFont, rawPdf, stream, type Stream } from '../../e2e/src/samples/rawPdf.ts';
import { REFUSING } from '../src/endless.ts';
import { LOST } from '../src/whole.ts';

const PDFJS = `${process.cwd()}/node_modules/pdfjs-dist/`;
/** The very file that the site has. */
const PLAIN = readFileSync(`${PDFJS}legacy/build/pdf.worker.min.mjs`, 'utf8');
/** With the same behind it as in `worker.ts`. */
const GUARDED = `${PLAIN}\n${REFUSING}`;

/** More than anything can have. */
const MANY = 2 ** 31 - 1;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.repeat(20);

interface Read {
  /** What the first page is drawn with: the commands, and every picture. */
  drawn: unknown;
  /** What the second one says. There is nothing wrong with it. */
  second: string;
  /** What pdf.js says in its console. */
  said: string[];
}

/** Runs in a program of its own, where pdf.js does the work of its worker right there. It goes there as text, so it can use nothing from outside. */
async function readBoth({ getDocument, OPS }: typeof import('pdfjs-dist/legacy/build/pdf.mjs'), folder: string): Promise<void> {
  const said: string[] = [];
  console.warn = (message) => void said.push(String(message));
  const bytes = await new Promise<Uint8Array>((resolve) => void process.once('message', resolve));
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 1, cMapUrl: `${folder}cmaps/`, standardFontDataUrl: `${folder}standard_fonts/`, wasmUrl: `${folder}wasm/` }).promise;
  const [first, second] = [await doc.getPage(1), await doc.getPage(2)];
  const { fnArray, argsArray } = await first.getOperatorList();
  const awaited = fnArray.flatMap((step, index) => (step === OPS.dependency ? (argsArray[index] as string[]) : [])).filter((id) => !id.startsWith('g_'));
  const pictures = await Promise.all(awaited.map((id) => new Promise((resolve) => void first.objs.get(id, resolve))));
  const { items } = await second.getTextContent();
  const texts = items.map((item) => ('str' in item ? item.str : ''));
  process.send!({ drawn: { fnArray, argsArray, pictures }, second: texts.join(''), said } satisfies Read);
}

/**
 * Has pdf.js read a file with two pages. On the site a worker does this. Here it is another program, so that what never ends
 * does not stop the test, and what fills the memory does not end it: it has no more than this.
 */
async function read(draws: string, objects: Record<number, string | Stream>, script = GUARDED): Promise<Read> {
  const { bytes } = rawPdf('endless.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [4 0 R 5 0 R] /Count 2 /MediaBox [0 0 100 100] /Resources 3 0 R >>',
    3: '<< /Font << /Sound 8 0 R /Odd 10 0 R >> /XObject << /Odd 10 0 R >> /Shading << /Odd 10 0 R >> /ColorSpace << /Odd [/Separation /Ink /DeviceRGB 10 0 R] >> >>',
    4: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R >>',
    5: '<< /Type /Page /Parent 2 0 R /Contents 7 0 R >>',
    6: stream(draws),
    7: stream('BT /Sound 9 Tf 10 10 Td (Second) Tj ET'),
    8: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...objects,
  });
  const other = spawn(process.execPath, ['--max-old-space-size=200', '--input-type=module', '-'], { stdio: ['pipe', 'ignore', 'ignore', 'ipc'], serialization: 'advanced' });
  onTestFinished(() => void other.kill('SIGKILL'));
  // On Windows the folder has backslashes in it.
  const reader = pathToFileURL(`${PDFJS}legacy/build/pdf.min.mjs`).href;
  other.stdin!.end(`${script}\nawait (${readBoth})(await import(${JSON.stringify(reader)}), ${JSON.stringify(PDFJS)});`);
  other.send(bytes);
  return new Promise((resolve, reject) => {
    other.on('message', (answer) => resolve(answer as Read));
    other.on('exit', (code, signal) => reject(new Error(`The other program has ended with ${signal ?? code}`)));
  });
}

const PICTURE = 'q 50 0 0 50 10 10 cm /Odd Do Q';
const picture = (says: string, body: string | Uint8Array = LETTERS) => stream(body, `/Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray ${says}`);
/** Without a size of its own. */
const line = (says: string) => stream(LETTERS, `/Type /XObject /Subtype /Image ${says}`);
/** Each row says only what is different from the one before. */
const inRows = (says: string) => picture(
  `/BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << ${says} >>`,
  new Uint8Array(deflateSync(Array.from({ length: 8 }, (_, row) => `\x02${LETTERS.slice(row, row + 8)}`).join(''))),
);

const MESH = '/Odd sh';
const mesh = (type: number, says: string, body: string) => stream(body, `/ShadingType ${type} /ColorSpace /DeviceGray /Decode [0 100 0 100 0 1] ${says}`);
/** A triangle, and two that go on from it. */
const TRIANGLES = '\0aba\0dbf\0cga\x01hhc\x02kkz';

const INK = '/Odd cs 0.5 scn 10 10 50 50 re f';
const samples = (says: string, body: string | Uint8Array = LETTERS) => stream(body, `/FunctionType 0 /Domain [0 1] /Range [0 1 0 1 0 1] ${says}`);

/** A drawing on the page, or in another one. */
const form = (draws: string, inside = '') => stream(draws, `/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Resources << ${inside} >>`);
const SIGN = form('1 1 1 1 re f');
/** So many of them, from object 10 on, and each has the next one in it. The last one is a little sign. */
const inEachOther = (levels: number, next: (number: number) => Stream) =>
  Object.fromEntries(Array.from({ length: levels }, (_, index) => [10 + index, index === levels - 1 ? SIGN : next(11 + index)]));
const drawnBy = (draws: string) => (next: number) => form(draws, `/XObject << /X ${next} 0 R >>`);

const WRITING = 'BT /Odd 20 Tf 10 50 Td <76F4> Tj ET';

/** A font of two letters, each of which is a drawing. Object 20 is written in the font Odd, and object 21 is a plain box. */
const drawnFont = (inside: string) =>
  `<< /Type /Font /Subtype /Type3 /FontMatrix [0.001 0 0 0.001 0 0] /FontBBox [0 0 1000 1000] /FirstChar 97 /LastChar 98 /Widths [800 800] ${inside}
    /Encoding << /Differences [97 /a /b] >> /CharProcs << /a 20 0 R /b 21 0 R >> >>`;
const LETTERS_DRAWN = { 20: stream('800 0 d0 BT /Odd 300 Tf (b) Tj ET'), 21: stream('800 0 d0 0 0 500 700 re f') };
/** Two stamps on the page, one in each of the fonts 30 and 31. What lies on a page is read all at the same time, and so are these. */
const inTwoStamps = (one: string, other: string) => ({
  ...LETTERS_DRAWN, 30: drawnFont(one), 31: drawnFont(other), 4: '<< /Type /Page /Parent 2 0 R /Contents 6 0 R /Annots [40 0 R 41 0 R] >>',
  ...Object.fromEntries([0, 1].flatMap((which) => [
    [40 + which, `<< /Type /Annot /Subtype /Stamp /Rect [0 0 90 90] /AP << /N ${50 + which} 0 R >> >>`],
    [50 + which, form('BT /Odd 20 Tf 10 50 Td (ab) Tj ET', `/Font << /Odd ${30 + which} 0 R >>`)],
  ])),
});
const withOdd = (number: number) => `/Resources << /Font << /Odd ${number} 0 R >> >>`;

describe('there is an end to it', () => {
  test.each<[string, string, Record<number, string | Stream>]>([
    ['a picture has two billion bits for each value', PICTURE, { 10: picture(`/BitsPerComponent ${MANY}`) }],
    // pdf.js counts in 32 bits. Of a longer value nothing is left that means anything.
    ['a picture has one bit more for each value than pdf.js has room for', PICTURE, { 10: picture('/BitsPerComponent 33') }],
    ['what is see-through in a picture has two billion of them', PICTURE, { 10: picture('/BitsPerComponent 8 /SMask 11 0 R'), 11: picture(`/BitsPerComponent ${MANY}`) }],
    ['a picture written among the commands has them', `q 50 0 0 50 10 10 cm BI /W 80 /H 5 /CS /G /BPC ${MANY} ID ${LETTERS} EI Q`, {}],
    // With two billion a browser fills all the memory there is. Nobody who runs this is to see that, and five million are no less wrong.
    ['a picture is five million dots wide', PICTURE, { 10: line('/Width 5000000 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 1') }],
    ['a stencil is as high', PICTURE, { 10: line('/Width 1 /Height 5000000 /ImageMask true') }],
    ['what is see-through in a picture is as wide', PICTURE, { 10: line('/Width 8 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 1 /SMask 11 0 R'), 11: line('/Width 5000000 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 1') }],
    ['a place in a mesh has two billion bits', MESH, { 10: mesh(4, `/BitsPerFlag 8 /BitsPerCoordinate ${MANY} /BitsPerComponent 8`, TRIANGLES.repeat(20)) }],
    ['a colour in a mesh has them', MESH, { 10: mesh(4, `/BitsPerFlag 8 /BitsPerCoordinate 8 /BitsPerComponent ${MANY}`, TRIANGLES.repeat(20)) }],
    ['what a corner of a mesh goes on from has them', MESH, { 10: mesh(4, `/BitsPerFlag ${MANY} /BitsPerCoordinate 8 /BitsPerComponent 8`, TRIANGLES.repeat(20)) }],
    // pdf.js then reads nothing, and does so for ever.
    ['nobody says how many bits a place in a mesh has', MESH, { 10: mesh(5, '/VerticesPerRow 2 /BitsPerComponent 8', LETTERS) }],
    ['a word stands where a mesh should say how many bits a colour has', MESH, { 10: mesh(5, '/VerticesPerRow 2 /BitsPerCoordinate 8 /BitsPerComponent /Eight', LETTERS) }],
    ['nobody says how a corner of a mesh goes on', MESH, { 10: mesh(4, '/BitsPerCoordinate 8 /BitsPerComponent 8', TRIANGLES) }],
    ['nothing in a mesh has any bits', MESH, { 10: mesh(5, '/VerticesPerRow 2 /BitsPerCoordinate 0 /BitsPerComponent 0', LETTERS) }],
    ['each of the values that a colour is reckoned from has two billion bits', INK, { 10: samples(`/Size [2] /BitsPerSample ${MANY}`) }],
    ['there are a billion values to reckon a colour from, says the file, and it has five hundred', INK, { 10: samples('/Size [1000000000] /BitsPerSample 8') }],
    ['there are as many because the ways to combine them are', INK, { 10: stream(LETTERS, `/FunctionType 0 /Domain [${'0 1 '.repeat(30)}] /Range [0 1 0 1 0 1] /Size [${'2 '.repeat(30)}] /BitsPerSample 8`) }],
    ['a packed picture has a hundred billion colours', PICTURE, { 10: inRows('/Predictor 2 /Columns 8 /Colors 99999999999') }],
    // A few lines, and 16 million signs to draw, or 27 billion.
    ['each of 25 drawings has the next one twice', '/Odd Do', inEachOther(25, drawnBy('/X Do /X Do'))],
    ['a drawing has the next one 3,000 times, that the next one, and so on', '/Odd Do', inEachOther(4, drawnBy('/X Do '.repeat(3000)))],
    ['each is the mask of the next, twice', '/Odd Do', inEachOther(25, (next) => form('/A gs 0 0 9 9 re f /B gs 0 0 9 9 re f', `/ExtGState << ${['A', 'B'].map((name) => `/${name} << /SMask << /S /Alpha /G ${next} 0 R >> >>`).join(' ')} >>`))],
    // pdf.js knows a font that is written in itself, and leaves out what is. But not if it begins with two of them at the same time.
    ['two fonts are written in each other', '', inTwoStamps(withOdd(31), withOdd(30))],
    ['a font is written in itself', 'BT /Odd 20 Tf 10 50 Td (ab) Tj ET', { ...LETTERS_DRAWN, 10: drawnFont(withOdd(10)) }],
    ['one is that has no number of its own', 'BT /Odd 20 Tf 10 50 Td (ab) Tj ET', { ...LETTERS_DRAWN, 3: `<< /Font << /Sound 8 0 R /Odd ${drawnFont('')} >> >>` }],
    // pdf.js takes it for one of no length, and draws nothing of the picture.
    ['a row of a packed picture is longer than pdf.js can count', PICTURE, { 10: inRows(`/Predictor 12 /Columns ${MANY}`) }],
  ])('if %s: the page has a loss, and the next one is read', async (_, draws, objects) => {
    const { second, said } = await read(draws, objects);
    expect(second).toBe('Second');
    expect(said.filter((one) => LOST.test(one))).not.toEqual([]);
  });

  test.each([
    ['a width for two billion characters', `/W [0 ${MANY} 500]`, ''],
    ['one for characters below the first', `/W [-${MANY} 10 500]`, ''],
    ['one for as many, and says so somewhere else', '/W [0 11 1 R 500]', ''],
    ['a height for two billion characters', `/W2 [0 ${MANY} -1000 500 880]`, '-V'],
  ])('if a font has %s: no character has a number like that, and nothing is lost', async (_, widths, way) => {
    const font = outsideFont(10, { encoding: `UniGB-UCS2${way || '-H'}`, widths: widths.replace('11 1 R', '20 0 R') });
    const { second, said } = await read(WRITING, { ...font, 20: String(MANY) });
    expect(second).toBe('Second');
    expect(said.filter((one) => LOST.test(one))).toEqual([]);
  });
});

// pdf.js would give away the piece of memory that everything packed begins with, and here the next page is packed.
test.each([
  '/Width 8 /Height -8 /ImageMask true /Filter /ASCIIHexDecode', '/Width -80 /Height 8 /ImageMask true /Filter /ASCIIHexDecode',
  '/Width 8 /Height 8 /BitsPerComponent -1 /ColorSpace /DeviceRGB /Filter [/ASCIIHexDecode /DCTDecode]',
])('a picture with a side or bits below nothing is left out, and what comes after it can be unpacked (%s)', async (says) => {
  const letters = Buffer.from('BT /Sound 9 Tf 10 10 Td (Second) Tj ET').toString('hex');
  const { second, said } = await read(PICTURE, {
    7: stream(`${letters}>`, '/Filter /ASCIIHexDecode'),
    10: stream(`${'5a'.repeat(200)}>`, `/Type /XObject /Subtype /Image ${says}`),
  });
  expect(second).toBe('Second');
  expect(said.filter((one) => LOST.test(one))).not.toEqual([]);
});

// As a letter it would never be drawn to its end: pdf.js goes along its edge from dot to dot, and with half a dot in a row it meets none of them again.
test.each(['/Width 0.5 /Height 8', '/Width 8 /Height 7.5'])('a stencil with a part of a dot to a side is left out (%s)', async (says) => {
  const { said } = await read(PICTURE, { 10: stream(`${'5a'.repeat(200)}>`, `/Type /XObject /Subtype /Image /ImageMask true ${says} /Filter /ASCIIHexDecode`) });
  expect(said.filter((one) => LOST.test(one))).not.toEqual([]);
});

describe('all that can be read is read as it always was', () => {
  test.each<[string, string, Record<number, string | Stream>]>([
    ...[1, 2, 4, 8, 16].map((bits): [string, string, Record<number, Stream>] => [`a picture with ${bits} bits for each value`, PICTURE, { 10: picture(`/BitsPerComponent ${bits}`) }]),
    // No file should have these. pdf.js makes something of them, and that is not ours to judge.
    ...[3, 9, 24, 32].map((bits): [string, string, Record<number, Stream>] => [`one with ${bits}`, PICTURE, { 10: picture(`/BitsPerComponent ${bits}`) }]),
    // 200 inches at 2,400 dots to the inch.
    ['a scan of a roll of paper', PICTURE, { 10: line('/Width 480000 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 1') }],
    ['a stencil as long', PICTURE, { 10: line('/Width 2 /Height 480000 /ImageMask true') }],
    ['one that says so in a text', PICTURE, { 10: picture('/BitsPerComponent (4)') }],
    ['one in rows that go on from each other', PICTURE, { 10: inRows('/Predictor 12 /Columns 8') }],
    ['one whose rows go on from each other, and in themselves', PICTURE, { 10: inRows('/Predictor 2 /Columns 9') }],
    ['a mesh of triangles', MESH, { 10: mesh(4, '/BitsPerFlag 8 /BitsPerCoordinate 8 /BitsPerComponent 8', TRIANGLES) }],
    ['one that says of no corner how it goes on, for each of them begins anew', MESH, { 10: mesh(4, '/BitsPerFlag 0 /BitsPerCoordinate 8 /BitsPerComponent 8', LETTERS) }],
    ['one in rows, whose places are as exact as can be', MESH, { 10: mesh(5, '/VerticesPerRow 2 /BitsPerCoordinate 32 /BitsPerComponent 16', LETTERS) }],
    ['one of curved patches', MESH, { 10: mesh(6, '/BitsPerFlag 8 /BitsPerCoordinate 8 /BitsPerComponent 8', `\0${LETTERS.slice(0, 28)}`) }],
    ['a colour that is reckoned from values', INK, { 10: samples('/Size [100] /BitsPerSample 8') }],
    ['one that is, although the last of them are missing', INK, { 10: samples('/Size [1000] /BitsPerSample 16') }],
    ['one for which there are a million of them', INK, { 10: samples('/Size [1500000] /BitsPerSample 8', new Uint8Array(4_500_000).map((_, index) => index % 251)) }],
    ['the same little sign in 120,000 places', '/Odd Do '.repeat(120_000), { 10: SIGN }],
    ['a drawing with as many', '/Odd Do', inEachOther(2, drawnBy('/X Do '.repeat(120_000)))],
    ['drawings in one another, and the same ones again', '/Odd Do '.repeat(50), inEachOther(6, drawnBy('/X Do /X Do'))],
    ['two fonts, and the letters of one have some of the other in them', '', inTwoStamps(withOdd(31), '/Resources << /Font << /Odd 8 0 R >> >>')],
    ['a font with a width for every character that there can be', WRITING, outsideFont(10, { widths: '/W [0 65535 400 30 [500 600] 32 40 700]' })],
    ['one that is written from top to bottom', WRITING, outsideFont(10, { encoding: 'UniGB-UCS2-V', widths: '/W2 [0 65535 -900 400 800 40 [-500 300 700]]' })],
  ])('%s', async (_, draws, objects) => {
    const plain = await read(draws, objects, PLAIN);
    expect(plain.said.filter((one) => LOST.test(one))).toEqual([]);
    expect(await read(draws, objects)).toEqual(plain);
  });
});
