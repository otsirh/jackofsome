import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PDFDocument, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { unpacked } from '@jackofsome/pdf/content';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, test } from 'vitest';
import { stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { find, FIRST, marked, PAGE, tagged } from '../../../packages/pdf/test/tagged.ts';
import { exportPdf } from '../src/engine/export.ts';
import { readPage } from '../src/engine/read.ts';
import type { Item, PageInfo, Widget } from '../src/engine/types.ts';

const FONT = new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const look = (content: string) => stream(content, '/Type /XObject /Subtype /Form /BBox [0 0 200 40] /Resources << /Font << /F1 4 0 R >> >>');

async function sign(bytes: Uint8Array, items: Item[]): Promise<Uint8Array> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const [pages, widgets]: [PageInfo[], Widget[]] = [[], []];
  for (let index = 0; index < doc.numPages; index++) pages.push(await readPage(await doc.getPage(index + 1), index, widgets, {}));
  return exportPdf({ bytes, password: null, pages, widgets, changes: {}, items, loadFont: async () => FONT, lang: 'en' });
}

test('screen readers find what they found, also where the page is written anew for what is added', async () => {
  // The program that made it has left a `q` open. The signature stands on a white field, and across a stamp that says something.
  const content = `q ${marked(0, 'Contract', 780)} ${marked(1, 'Signed by', 190)}`;
  const file = tagged([['H1', '', [0, 'Contract']], ['P', '', [0, 'Signed by'], ['Form', '/T (Signature)', `<< /Type /OBJR /Pg ${PAGE} 0 R /Obj 20 0 R >>`]], ['Annot', '/Alt (Paid)', `<< /Type /OBJR /Pg ${PAGE} 0 R /Obj 21 0 R >>`], ['P', '', [1, 'Next page']]], {
    catalog: '/AcroForm << /Fields [20 0 R] >>', root: '/ParentTreeNextKey 22', numbers: `20 ${FIRST + 2} 0 R 21 ${FIRST + 3} 0 R`, page: ['/Annots [20 0 R 21 0 R]'],
    objects: {
      20: '<< /Type /Annot /Subtype /Widget /FT /Sig /T (signature) /F 4 /Rect [100 100 300 140] /AP << /N 40 0 R >> /StructParent 20 >>',
      21: '<< /Type /Annot /Subtype /Stamp /F 4 /Rect [200 90 400 130] /AP << /N 41 0 R >> /StructParent 21 >>',
      40: look('1 g 0 0 200 40 re f'), 41: look('1 .4 .4 rg 0 0 200 40 re f BT /F1 20 Tf 0 g 5 12 Td (Paid) Tj ET'), 2000: stream(content),
    },
  });
  const before = await find(file);
  expect(before.whole).toBe('H1[Contract] P[Signed by Form{T: Signature}[<widget>]] Annot{Alt: Paid}[<stamp>] P[Next page]');
  const signed = await sign(file, [{ id: '1', page: 0, kind: 'image', src: PIXEL, x: 180, y: 712, width: 90, height: 30 }]);
  expect(await find(signed)).toEqual(before);

  // Both have gone onto the page, below the signature: there are two more drawings, and neither has its ground any more.
  const drawings = (await PDFDocument.load(signed)).context.enumerateIndirectObjects().flatMap(([, object]) =>
    (object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Form') ? [new TextDecoder().decode(unpacked(object))] : []));
  expect(drawings.filter((content) => content.includes('re f')).length).toBe(2);
  expect(drawings.length).toBe(4);
});
