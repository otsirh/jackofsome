import { PDFDict, PDFDocument, PDFRef } from '@cantoo/pdf-lib';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test, vi } from 'vitest';
import { rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { exportPdf } from '../src/engine/export.ts';
import { openPdf } from '../src/engine/open.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
const font = new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));

const SEEN = '[100 300 300 320]';
const place = (name: string, says: string, kind = '/Tx') =>
  `<< /Type /Annot /Subtype /Widget /F 4 /FT ${kind} /T (${name}) ${/\/Rect/.test(says) ? '' : `/Rect ${SEEN}`} ${says} /AP << /N 9 0 R >> >>`;

/** A form of one page with the field "name" and another one, of which this is said. */
function form(says: string, { page = '', layer = '', layers = '', kind }: { page?: string; layer?: string; layers?: string; kind?: string } = {}): File {
  const { name, bytes } = rawPdf('form.pdf', {
    1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R] /DA (/Helv 12 Tf 0 g) >> /OCProperties << /OCGs [6 0 R 7 0 R] /D << ${layers} >> >> >>`,
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Annots [4 0 R 5 0 R] ${page} >>`,
    4: place('name', '/Rect [100 200 300 220]'),
    5: place('other', says, kind),
    6: `<< /Type /OCG /Name (One) ${layer} >>`,
    7: '<< /Type /OCG /Name (Two) >>',
    8: '<< /Type /OCMD /OCGs [6 0 R 7 0 R] /P /AllOn >>',
    9: stream('0 0 9 9 re f', '/Type /XObject /Subtype /Form /BBox [0 0 200 20]'),
  });
  return new File([new Uint8Array(bytes)], name);
}
const fieldsIn = async (file: File) => (await openPdf(file)).widgets.map(({ field }) => field);

describe('a field that nobody can see is none to fill in', () => {
  test.each<[string, ...Parameters<typeof form>]>([
    ['its layer is switched off', '/OC 6 0 R', { layers: '/OFF [6 0 R]' }],
    ['all layers are, but for another one', '/OC 6 0 R', { layers: '/BaseState /OFF /ON [7 0 R]' }],
    ['its layer is only for printing', '/OC 6 0 R', { layer: '/Usage << /View << /ViewState /OFF >> /Print << /PrintState /ON >> >>' }],
    ['one of the two layers that it needs is off', '/OC 8 0 R', { layers: '/OFF [7 0 R]' }],
    ['it is for a signature, and its layer is off', '/OC 6 0 R', { layers: '/OFF [6 0 R]', kind: '/Sig' }],
    ['it is below what is left of the page', '/Rect [100 20 300 40]', { page: '/CropBox [0 100 400 400]' }],
    ['it is beside it', '/Rect [399.5 300 500 320]', { page: '/MediaBox [0 0 400 400]' }],
    ['it is above a page that is turned', '/Rect [20 100 40 300]', { page: '/CropBox [100 0 400 400] /Rotate 90' }],
  ])('%s', async (_, says, more) => {
    expect(await fieldsIn(form(says, more))).toEqual(['name']);
  });

  test('and keeps what it holds, and how that looks', async () => {
    const source = form('/OC 6 0 R /V (kept)', { layers: '/OFF [6 0 R]' });
    const filled = await exportPdf({ ...await openPdf(source), changes: { name: 'Мария' }, items: [], loadFont: async () => font, lang: 'en' });
    const [before, after] = await Promise.all([await source.arrayBuffer(), filled].map(async (bytes) => (await PDFDocument.load(bytes)).context.lookup(PDFRef.of(5), PDFDict)));
    expect(String(after)).toBe(String(before));
  });

  test('but what is filled in where it can be seen is in all of its places', async () => {
    const { name, bytes } = rawPdf('form.pdf', {
      1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] /DA (/Helv 12 Tf 0 g) >> /OCProperties << /OCGs [7 0 R] /D << /OFF [7 0 R] >> >> >>',
      2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Annots [5 0 R 6 0 R] >>',
      4: '<< /FT /Tx /T (name) /V (Ivan) /Kids [5 0 R 6 0 R] >>',
      5: `<< /Type /Annot /Subtype /Widget /F 4 /Parent 4 0 R /Rect ${SEEN} /OC 7 0 R >>`,
      6: '<< /Type /Annot /Subtype /Widget /F 4 /Parent 4 0 R /Rect [100 200 300 220] >>',
      7: '<< /Type /OCG /Name (One) >>',
    });
    const opened = await openPdf(new File([new Uint8Array(bytes)], name));
    expect(opened.widgets.map(({ id }) => id)).toEqual(['6R']);
    expect(opened.values).toEqual({ name: 'Ivan' });
    const filled = await exportPdf({ ...opened, changes: { name: 'Maria' }, items: [], loadFont: async () => font, lang: 'en' });
    const page = await (await openPdf(new File([new Uint8Array(filled)], name))).doc.getPage(1);
    expect((await page.getAnnotations()).map(({ fieldValue, hasAppearance }) => [fieldValue, hasAppearance])).toEqual([['Maria', true], ['Maria', true]]);
  });
});

test.each<[string, ...Parameters<typeof form>]>([
  ['its layer is switched on', '/OC 6 0 R', { layers: '/OFF [7 0 R]' }],
  ['its layer is only missing in print', '/OC 6 0 R', { layer: '/Usage << /View << /ViewState /ON >> /Print << /PrintState /OFF >> >>' }],
  ['its layer is not in the file', '/OC 99 0 R', {}],
  ['a part of it is on the page', '/Rect [300 300 500 320]', {}],
])('a field can be filled in if %s', async (_, says, more) => {
  expect(await fieldsIn(form(says, more))).toEqual(['name', 'other']);
});
