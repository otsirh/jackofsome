import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterEach, expect, test, vi } from 'vitest';
import { outsideFont, rawPages, rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';
import { changedPages } from '../src/changed.ts';
import { draw } from '../src/draw.ts';
import { tell } from './ownWorker.ts';

const PDFJS = `${process.cwd()}/node_modules/pdfjs-dist/`;

afterEach(() => void vi.restoreAllMocks());

const JAPANESE = { name: 'MS-Mincho', ordering: 'Japan1', encoding: 'UniJIS-UCS2-H' };
const CHINESE = { name: 'SimSun', ordering: 'GB1', encoding: 'UniGB-UCS2-H' };
const TAIWANESE = { name: 'MingLiU', ordering: 'CNS1', encoding: 'UniCNS-UCS2-H' };
const KOREAN = { name: 'Batang', ordering: 'Korea1', encoding: 'UniKS-UCS2-H' };
/** Has characters from everywhere, and does not say what for. */
const ANY = { name: 'Anything', ordering: 'Identity', encoding: 'Identity-H' };

/**
 * Draws a page with two fonts, neither of which is in the file. Gives back every letter with the language that it is drawn in, or
 * what else there is to `note`. `objects` are put in the place of those that the file has.
 */
async function written(content: string, {
  font = ANY, other = JAPANESE, catalog = '', damage = ['', ''], site = 'en', useSystemFonts = true, objects = {} as Record<number, string>,
  note = ({ lang }: CanvasRenderingContext2D) => lang as string,
} = {}): Promise<string[]> {
  tell({ lang: site });
  const Resources = '/Resources << /Font << /F1 10 0 R /F2 20 0 R >> /Pattern << /P 5 0 R >> /XObject << /Group 6 0 R >> >>';
  const { bytes } = rawPdf('letters.pdf', {
    1: `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`,
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R ${Resources} >>`,
    4: stream(content),
    5: stream('BT /F2 10 Tf <76F4> Tj ET', `/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 50 50] /XStep 50 /YStep 50 ${Resources}`),
    6: stream('BT <76F4> Tj ET', `/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Group << /S /Transparency /I true >> ${Resources}`),
    7: '(ja)',
    ...outsideFont(10, font),
    ...outsideFont(20, other),
    ...objects,
  });
  // In place of what a browser has. This computer may have the fonts, and nothing is to be drawn with them.
  vi.stubGlobal('FontFace', class { load = () => Promise.reject(new Error('It is not here')); });
  const ownerDocument = { fonts: new Set() } as unknown as HTMLDocument;
  const data = Buffer.from(Buffer.from(bytes).toString('latin1').replace(damage[0]!, damage[1]!), 'latin1');
  const opened = await getDocument({ data: new Uint8Array(data), verbosity: 0, useSystemFonts, ownerDocument, cMapUrl: `${PDFJS}cmaps/` }).promise;
  const page = await opened.getPage(1);
  const { canvas, context } = (opened.canvasFactory as { create: (width: number, height: number) => { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } }).create(100, 100);
  const letters: string[] = [];
  vi.spyOn(Object.getPrototypeOf(context) as CanvasRenderingContext2D, 'fillText').mockImplementation(function (this: CanvasRenderingContext2D, letter) {
    letters.push(`${letter} ${note(this)}`);
  });
  await draw(page, { canvas, viewport: page.getViewport({ scale: 1 }) }).drawn;
  await opened.loadingTask.destroy();
  return letters;
}

/** 直 and A, in the first of the fonts. */
const [ZHI, A] = ['<76F4> Tj', '<0041> Tj'];

test.each<[string, Parameters<typeof written>[1], language: string]>([
  ['Japanese', { font: JAPANESE, catalog: '/Lang (zh-CN)', site: 'zh' }, 'ja'],
  ['Chinese', { font: CHINESE, catalog: '/Lang (ja)', site: 'ja' }, 'zh-CN'],
  ['Chinese as in Taiwan', { font: TAIWANESE, site: 'zh' }, 'zh-TW'],
  ['Korean', { font: KOREAN, site: 'ja' }, 'ko'],
  // Its name is not in Latin letters, and pdf.js looks for no font by that.
  ['Japanese, with a name in Shift-JIS', { font: { ...JAPANESE, name: '#82l#82r#96#BE#92#A9' } }, 'ja'],
  ['Japanese, where no font is looked for by its name', { font: JAPANESE, useSystemFonts: false }, 'ja'],
])('a font that is not in the file is in the language of the characters that it is for: %s', async (_, how, language) => {
  // Latin letters too: such a font has its own.
  expect(await written(`BT /F1 10 Tf ${ZHI} ${A} ET`, how)).toEqual([`直 ${language}`, `A ${language}`]);
});

test('an old Chinese font is found out by its name, which has the bytes of a Chinese Windows, just as its text', async () => {
  // It says that it is for Western Europe. What pdf.js makes of it is a font for all of Chinese.
  const name = '#CB#CE#CC#E5';
  const objects = { 10: `<< /Type /Font /Subtype /TrueType /BaseFont /${name} /Encoding /WinAnsiEncoding /FontDescriptor 12 0 R >>` };
  expect(await written('BT /F1 10 Tf <D6B1> Tj ET', { font: { ...ANY, name }, objects, site: 'ja' })).toEqual(['直 zh-CN']);
});

test.each([[7, 'serif'], [5, 'sans-serif']])('characters that are all of one width are not those of a typewriter: with the flags %i they are %s', async (flags, kind) => {
  const objects = { 12: `<< /Type /FontDescriptor /FontName /MS-Mincho /Flags ${flags} /FontBBox [0 -140 1000 860] /ItalicAngle 0 /Ascent 860 /Descent -140 /StemV 80 >>` };
  const note = ({ font }: CanvasRenderingContext2D) => /(sans-serif|serif|monospace), ?"?ja"?$/.exec(font)?.[1] ?? font;
  for (const useSystemFonts of [true, false]) {
    expect(await written(`BT /F1 10 Tf ${ZHI} ET`, { font: JAPANESE, objects, note, useSystemFonts })).toEqual([`直 ${kind}`]);
  }
});

test.each<[string, Parameters<typeof written>[1], language: string]>([
  ['the file', { catalog: '/Lang (ja-JP)', site: 'zh' }, 'ja-JP'],
  ['the file, with two bytes for each letter', { catalog: '/Lang <FEFF006B006F>', site: 'zh' }, 'ko'],
  ['the file, as a program has it that knows no better', { catalog: '/Lang (zh_TW)', site: 'ja' }, 'zh-TW'],
  ['the site, as the file is in another language', { catalog: '/Lang (en-US)', site: 'ja' }, 'ja'],
  ['the site, as the file says nothing', { site: 'zh' }, 'zh'],
  ['the site, as nobody can read what the file says', { catalog: '/Lang 7 0 R', damage: ['7 0 obj', '9 0 obj'], site: 'ko' }, 'ko'],
  ['the site, as the font does not even say that it is for all', { damage: ['/CIDSystemInfo', '/Nothing      '], site: 'ko' }, 'ko'],
  ['nobody', { catalog: '/Lang (en-US)', site: 'bg' }, 'inherit'],
])('where the font is for all characters, the language is told by %s', async (_, how, language) => {
  // A Japanese font also has Latin letters, but there is no reason to take them from there.
  expect(await written(`BT /F1 10 Tf ${ZHI} ${A} ET`, how)).toEqual([`直 ${language}`, 'A inherit']);
});

test('every text is in its own language, wherever it stands', async () => {
  expect(await written(`BT /F2 10 Tf ${ZHI} /F1 10 Tf ${ZHI} /F2 10 Tf ${ZHI} ET`)).toEqual(['直 ja', '直 inherit', '直 ja']);
  // In the cell of a pattern, and in a group that goes on in the font from before it.
  expect(new Set(await written('/Pattern cs /P scn 0 0 100 100 re f'))).toEqual(new Set(['直 ja']));
  expect(await written('BT /F2 10 Tf ET /Group Do')).toEqual(['直 ja']);
  // Two fonts of the same name are one to pdf.js where it looks for it on the computer.
  expect(await written(`BT /F2 10 Tf ${ZHI} /F1 10 Tf ${ZHI} ET`, { font: { ...ANY, name: JAPANESE.name } })).toEqual(['直 ja', '直 inherit']);
});

test.each(['Anything', '3'])('a page is not taken for another one because the new file does not say in what language it is: with the font %s', async (name) => {
  vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
  const [original, made] = ['/Lang (ja-JP)', ''].map((says) => new Uint8Array(rawPdf('contract.pdf', {
    ...rawPages(['']),
    1: `<< /Type /Catalog /Pages 2 0 R ${says} >>`,
    3: '<< /Font << /F1 10 0 R >> >>',
    5: stream(`BT /F1 20 Tf 60 742 Td ${ZHI} ET`),
    ...outsideFont(10, { ...ANY, name }),
  }).bytes)) as [Uint8Array, Uint8Array];
  expect(await changedPages({ bytes: original, password: null }, made, [0])).toEqual([]);
});

test.each([
  ['how wide their letters are', 'H', '', '/DW 500'],
  ['how far a line goes down with each letter', 'V', '', '/DW2 [880 -500]'],
  ['where the letters stand in such a line', 'V', '/W2 [0 65535 -1000 500 880]', '/W2 [0 65535 -1000 100 880]'],
])('two fonts that share what the file says of them as a whole are two if they differ in %s', async (_, way, one, other) => {
  const encoding = `UniJIS-UCS2-${way}`;
  const [first, second] = [outsideFont(10, { ...JAPANESE, encoding, widths: one }), outsideFont(20, { ...JAPANESE, encoding, widths: other })];
  // The second has no description of its own. Of what is said twice, the last one counts.
  second[21] = second[21]!.replace('/FontDescriptor 22 0 R', '/FontDescriptor 12 0 R').replace('/DW 1000', other.startsWith('/DW ') ? '' : '/DW 1000');
  const { bytes } = rawPdf('two-fonts.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R /Resources << /Font << /F1 10 0 R /F2 20 0 R >> >> >>',
    4: stream('BT /F1 10 Tf <76F4> Tj ET BT /F2 10 Tf <76F4> Tj ET'),
    ...first,
    ...second,
  });
  const opened = await getDocument({ data: bytes, verbosity: 0, cMapUrl: `${PDFJS}cmaps/` }).promise;
  const { fnArray, argsArray } = await (await opened.getPage(1)).getOperatorList();
  const shown = argsArray.filter((_, step) => fnArray[step] === OPS.showText).map(([[{ width, vmetric }]]) => ({ width, vmetric: vmetric && [...vmetric] }));
  await opened.loadingTask.destroy();
  expect(shown).toHaveLength(2);
  expect(shown[1]).not.toEqual(shown[0]);
});
