import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { deflateSync } from 'node:zlib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test, vi } from 'vitest';
import { rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { exportPdf, LeftOutError } from '../src/engine/export.ts';
import { readPage } from '../src/engine/read.ts';
import type { Item, PageInfo, Widget } from '../src/engine/types.ts';

// While the file is written, nobody sees that a field or a note hides anything. The look at the finished file has to find it by itself.
vi.mock('@jackofsome/pdf/over', async (original) => ({ ...await original<object>(), hides: () => false }));

const FONT = new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
/** It lies on the right half of the note, which is at 100, 80 and 100 wide and 40 high. */
const items: Item[] = [{ id: '1', page: 0, kind: 'image', src: PIXEL, x: 155, y: 85, width: 40, height: 30 }];

type Objects = Parameters<typeof rawPdf>[1];
/** A box that is ticked, with a drawing for that: a tick as many programs draw it, with a pen that is a little wider than a line. */
const TICKED = '/Subtype /Widget /FT /Btn /T (box) /AS /Yes /AP << /N << /Yes 40 0 R >> >>';
const TICK = '1.5 w 60 20 m 70 8 l 88 32 l S';
const LISTS = `/Resources << /Font << /F1 5 0 R >> /ExtGState << /Dark << /BM /Multiply >> /Half << /ca .4 /CA .4 >> /Wide << /LW 30 >> >>
  /Shading << /Fade << /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 100 0] /Function << /FunctionType 2 /Domain [0 1] /N 1 >> >> >>
  /XObject << /Photo 9 0 R /Inner 10 0 R /Group 11 0 R /Stencil 12 0 R >> >>`;
const drawing = (content: string, more = '') => stream(content, `/Type /XObject /Subtype /Form /BBox [0 0 100 40] ${LISTS} ${more}`);

/** pdf.js can read such a drawing, and pdf-lib cannot: every byte is a distance from the one above it, and there is none. */
const predicted = (content: string) =>
  stream(deflateSync(`\0${content}`), `/BBox [0 0 100 40] ${LISTS} /Filter /FlateDecode /DecodeParms << /Predictor 10 /Columns ${content.length} >>`);

/** Whether the person is asked about a page with this note, once something has been put on it. */
async function isAsked(look: string, says = '', more: Objects = {}): Promise<boolean> {
  const { bytes } = rawPdf('noted.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] ${LISTS} /Contents 4 0 R /Annots [20 0 R] >>`,
    4: stream('BT /F1 20 Tf 20 160 Td (Before) Tj ET'),
    5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    // It has more dots than what is added. Of the page itself such pictures are not looked at.
    9: stream(deflateSync('\x20'.repeat(300)), '/Type /XObject /Subtype /Image /Width 10 /Height 10 /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /FlateDecode'),
    10: drawing('1 g 0 0 50 40 re f'),
    11: drawing('1 g 0 0 100 40 re f', '/Group << /S /Transparency /I true >>'),
    12: stream('\x00', '/Type /XObject /Subtype /Image /ImageMask true /Width 1 /Height 1 /BitsPerComponent 1'),
    20: `<< /Type /Annot /F 4 /Rect [100 80 200 120] /Subtype /Stamp ${look && '/AP << /N 40 0 R >>'} ${says} >>`,
    40: drawing(look),
    ...more,
  });
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const [pages, widgets]: [PageInfo[], Widget[]] = [[], []];
  pages.push(await readPage(await doc.getPage(1), 0, widgets, {}));
  const error = await exportPdf({ bytes, password: null, pages, widgets, changes: {}, items, loadFont: async () => FONT, lang: 'en' })
    .then(() => null, (error: unknown) => error);
  if (error && !(error instanceof LeftOutError)) throw error;
  if (error) expect(error).toMatchObject({ unseenOn: [0], widgets: [] });
  return error !== null;
}

describe('the look at the finished file finds by itself what is over something that was added:', () => {
  test.each<[string, string, string?, Objects?]>([
    ['a ground', '1 g 0 0 100 40 re f'],
    ['one that is larger than the note', '1 g -50 -50 900 900 re f'],
    ['one in the shape of an L', '1 g 0 0 m 100 0 l 100 20 l 60 20 l 60 40 l 0 40 l h f'],
    ['one with round corners', '1 g 10 0 m 90 0 l 100 0 100 10 100 20 c 100 40 l 10 40 l 0 40 0 0 10 0 c f'],
    ['one that is painted together with its frame', '1 g 0 0 100 40 re B'],
    ['a picture', 'q 100 0 0 40 0 0 cm /Photo Do Q'],
    ['a picture among the commands', 'q 100 0 0 40 0 0 cm BI /W 2 /H 1 /BPC 8 /CS /G ID \xc8\xc8 EI Q'],
    ['a stencil', '1 g q 100 0 0 40 0 0 cm /Stencil Do Q'],
    ['colors that run into one another', '/Fade sh'],
    ['a line that is as wide as the note is high', '1 G 40 w 0 20 m 100 20 l S'],
    ['one that a list of settings makes wide', '1 G /Wide gs 0 20 m 100 20 l S'],
    ['thin lines side by side', `1 G .5 w ${Array.from({ length: 80 }, (_, line) => `0 ${line / 2} m 100 ${line / 2} l`).join(' ')} S`],
    ['a drawing in the drawing that is moved', 'q 1 0 0 1 50 0 cm /Inner Do Q'],
    ['a group', '/Group Do'],
    ['something after a part that was cut out and put back', 'q 0 0 5 5 re W n Q 1 g 0 0 100 40 re f'],
    ['something after what lets everything through', 'q /Half gs 0 0 9 9 re f Q 1 g 0 0 100 40 re f'],
    ['what a command needs, written before another one', 'q 100 0 0  q 40 0 0 cm /Photo Do Q Q'],
    ['a ground that only pdf.js can read', '', '/AP << /N 41 0 R >>', { 41: predicted('1 g 0 0 100 40 re f') }],
    // It goes back to before the note there, and nobody can tell where it paints then.
    ['anything, once more is closed than was opened', '', '/AP << /N 41 0 R >>', { 41: predicted('Q 1 g 0 0 1 1 re f') }],
    ['a look that is stretched and turned', '', '/AP << /N 41 0 R >>', { 41: stream('1 g 0 0 20 25 re f', '/BBox [0 0 20 50] /Matrix [0 1 -1 0 0 0]') }],
    ['a field that is nothing but a color, which the viewer of Firefox makes a box of', '', '/Subtype /Widget /FT /Tx /T (name) /MK << /BG [1] >>'],
    ['the wide frame of such a box', '', '/Subtype /Widget /FT /Tx /T (name) /MK << /BC [1 0 0] >> /BS << /W 8 >>'],
    ['a dot in a box to tick', '60 8 24 24 re f', TICKED],
    ['a tick that is drawn with a brush', `${TICK.replace('1.5', '4')}`, TICKED],
    ['lines like that of a tick, in a note', TICK],
  ])('%s', async (_, look, says, more) => {
    expect(await isAsked(look, says, more)).toBe(true);
  });

  test.each<[string, string, string?, Objects?]>([
    ['letters', 'BT /F1 40 Tf 50 5 Td (Paid) Tj ET'],
    ['a frame', '1 w 1 1 98 38 re S'],
    ['a frame that is filled between its two edges', '0 0 100 40 re 1 1 98 38 re f*'],
    ['a line', '1 w 50 20 m 100 20 l S'],
    ['a ground beside it', '1 g 0 0 50 40 re f'],
    ['one that is cut off', '0 0 50 40 re W n 1 g 0 0 100 40 re f'],
    ['one that is cut off in a drawing in the drawing', 'q 0 0 50 40 re W n /Group Do Q'],
    ['what only makes darker what is there', '/Dark gs 1 1 0 rg 0 0 100 40 re f'],
    ['a group that does so', '/Dark gs /Group Do'],
    ['what lets most of it through', '/Half gs 1 g 0 0 100 40 re B'],
    ['a path that is not painted', '0 0 100 40 re n'],
    ['the tick in a box to tick', TICK, TICKED],
    ['nothing', ' '],
    ['a hidden field with a color', '', '/F 2 /Subtype /Widget /FT /Tx /T (name) /MK << /BG [1] >>'],
    ['the wide frame of a field around it', '', '/Subtype /Widget /FT /Tx /T (name) /MK << /BC [1 0 0] >> /BS << /W 4 >>'],
    ['the wide frame of a hidden field', '', '/F 2 /Subtype /Widget /FT /Tx /T (name) /MK << /BC [1 0 0] >> /BS << /W 8 >>'],
    ['a ground beside it that only pdf.js can read', '', '/AP << /N 41 0 R >>', { 41: predicted('1 g 0 0 50 40 re f') }],
  ])('but not %s', async (_, look, says, more) => {
    expect(await isAsked(look, says, more)).toBe(false);
  });
});
