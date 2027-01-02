import { PDFDocument } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test } from 'vitest';
import { rawPdf } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { exportPdf } from '../src/engine/export.ts';
import { multiply } from '../src/engine/geometry.ts';
import { readPage } from '../src/engine/read.ts';
import type { Matrix, TextWidget, Widget } from '../src/engine/types.ts';
import { loadFont } from './font-files.ts';

const open = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), verbosity: 0 }).promise;

test.each([0, 90, 180, 270, -90])('on a page that is turned by %i, each field says how the file turns what is written in it, as the page is seen', async (rotate) => {
  const turns = [0, 90, 180, 270, -90];
  const all = turns.map((_, index) => `${10 + index} 0 R`).join(' ');
  const { bytes } = rawPdf('form.pdf', {
    1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${all}] /DA (/Helv 12 Tf 0 g) >> >>`,
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Rotate ${rotate} /Annots [${all}] >>`,
    ...Object.fromEntries(turns.map((turn, index) => [
      10 + index, `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T (${index}) /Rect [${10 + index * 110} 10 ${110 + index * 110} 50] /MK << /R ${turn} >> >>`,
    ])),
  });
  const widgets: Widget[] = [];
  const page = await readPage(await (await open(bytes)).getPage(1), 0, widgets, {});
  const changes = Object.fromEntries(widgets.map(({ field }) => [field, `Field ${field}`]));
  const made = await PDFDocument.load(await exportPdf({ bytes, password: null, pages: [page], widgets, changes, items: [], loadFont, lang: 'en' }));
  // So that the text of the fields is the text of the page.
  made.getForm().flatten({ updateFieldAppearances: false });
  const { items } = await (await (await open(await made.save())).getPage(1)).getTextContent();

  const turned = new Map(items.flatMap((item) => {
    if (!('str' in item) || !item.str.trim()) return [];
    const [across, down] = multiply(page.transform, item.transform as Matrix);
    return [[item.str, (Math.round((Math.atan2(down, across) * 180) / Math.PI) + 360) % 360] as const];
  }));
  expect(widgets.map(({ field, turn }) => [`Field ${field}`, turn])).toEqual([...turned]);
  // Two sides of a field are as long as what is written in it. On a page that is seen on its side they are the other two.
  for (const widget of widgets as TextWidget[]) {
    const { rect, turn, width, height } = widget;
    expect([width, height]).toEqual(turn % 180 === 0 ? [rect.width, rect.height] : [rect.height, rect.width]);
  }
});
