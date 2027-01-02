// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test, vi } from 'vitest';
import { rawPdf } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { openPdf } from '../src/engine/open.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

// The name of a field is for programs. Whoever has a page read out needs to hear what to fill in, and a form says so in its hints.

const NAME = 'topmostSubform[0].Page1[0].c1_1[0]';
/** What each place of the fields on a page is called, in the order of the page. */
async function labelsOf(fields: Record<number, string>, notes = '11 0 R 12 0 R') {
  const { bytes, name } = rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R] /DA (/F1 9 Tf 0 g) /DR << /Font << /F1 5 0 R >> >> >> >>', 2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Annots [${notes}] >>`, 5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', ...fields,
  });
  const { widgets, close } = await openPdf(new File([bytes as Uint8Array<ArrayBuffer>], name));
  close();
  return widgets.map(({ label }) => label);
}
const place = (x: number, more: string) => `<< /Type /Annot /Subtype /Widget /F 4 /Rect [${x} 50 ${x + 80} 70] ${more} >>`;
const round = (x: number, state: string, more = '') => place(x, `/Parent 10 0 R /AS /Off /AP << /N << /${state} 20 0 R /Off 20 0 R >> >> ${more}`);

test.each<[string, Record<number, string>, string[], string?]>([
  ['above its round buttons', { 10: `<< /FT /Btn /Ff 49152 /T (${NAME}) /TU (Married filing jointly) /Kids [11 0 R 12 0 R] >>`, 11: round(10, 'a'), 12: round(110, 'b') },
    ['Married filing jointly', 'Married filing jointly']],
  ['above its places for a text', { 10: `<< /FT /Tx /T (${NAME}) /TU (Your name) /Kids [11 0 R 12 0 R] >>`, 11: place(10, '/Parent 10 0 R'), 12: place(110, '/Parent 10 0 R') }, ['Your name', 'Your name']],
  ['above them, and each button has one of its own', { 10: `<< /FT /Btn /Ff 49152 /T (${NAME}) /TU (Status) /Kids [11 0 R 12 0 R] >>`, 11: round(10, 'a', '/TU (Single)'), 12: round(110, 'b', '/TU ()') },
    ['Single', 'Status']],
  ['where the field is written together with its place', { 10: place(10, `/FT /Tx /T (${NAME}) /TU (Your name)`) }, ['Your name'], '10 0 R'],
  // That is no field. What it says is about all that is in it.
  ['only above a group of fields', { 10: '<< /T (Page1) /TU (Personal data) /Kids [11 0 R 12 0 R] >>', 11: place(10, '/FT /Tx /T (a) /Parent 10 0 R'), 12: place(110, '/FT /Tx /T (b) /Parent 10 0 R') }, ['Page1.a', 'Page1.b']],
  ['nowhere', { 10: `<< /FT /Btn /Ff 49152 /T (${NAME}) /Kids [11 0 R 12 0 R] >>`, 11: round(10, 'a'), 12: round(110, 'b') }, [NAME, NAME]],
])('a field is called by its hint if that is %s', async (_, fields, labels, notes) => {
  expect(await labelsOf({ 20: '<< >>', ...fields }, notes)).toEqual(labels);
});
