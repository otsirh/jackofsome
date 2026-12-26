import { PDFDocument } from '@cantoo/pdf-lib';
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { expect, test, vi } from 'vitest';
import { rawPdf, stream, type RawOptions } from '../../e2e/src/samples/rawPdf.ts';
import { PageCopier } from '../src/copy/pages.ts';
import { openDocument } from '../src/open.ts';
import { load } from '../src/write.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

const field = (name: string) => `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T ${name} /V (Maria) /Rect [60 600 260 620] >>`;
const pageWith = (note: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Annots [${note} 0 R] >>`;
/** A form of two pages. The second one has a field with this name. */
const form = (name: string, options?: RawOptions, listed = '6 0 R 7 0 R') => rawPdf('form.pdf', {
  1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${listed}] >> >>`,
  2: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
  3: pageWith(6), 4: pageWith(7), 5: stream('0 0 m 9 9 l S'), 6: field('(name)'), 7: field(name),
}, options).bytes;

const asText = (file: Uint8Array) => Buffer.from(file).toString('latin1');
const asBytes = (file: string) => new Uint8Array(Buffer.from(file, 'latin1'));

/** A form in whose list of contents the second field is said to be a little further on. */
function misplaced(): Uint8Array {
  const file = asText(form('(city)'));
  const place = (more: number) => `${String(file.indexOf('\n7 0 obj') + 1 + more).padStart(10, '0')} 00000 n`;
  return asBytes(file.replace(place(0), place(5)));
}

/** Whether pdf.js, which Firefox and many sites use too, can read the form of a file. If it cannot, it draws none of the pages with a field. */
const isRead = (file: Uint8Array) => getDocument({ data: file.slice() }).promise.then((doc) => doc.getFieldObjects()).then(() => true, () => false);

const pagesOf = (doc: PDFDocumentProxy) => Promise.all([1, 2].map((number) => doc.getPage(number)));

test.each([
  ['the name of a field is nothing', form('null'), ''],
  ['the name of a field is a list', form('[1]'), ''],
  ['the name of a field is a list, and the file is locked', form('[1]', { lock: { revision: 4, user: 'secret' } }), 'secret'],
  ['a field is not where the file says that it is', misplaced(), ''],
  ['the name of a field is nothing, and the file is cut off in its list of contents', asBytes(asText(form('null')).split(' >>\nstartxref')[0]!), ''],
])('what lies on the pages can be read, and they are saved as they are shown, although %s', async (_, file, typed) => {
  const { doc, bytes, password, close } = await openDocument(file, typed);
  const pages = await pagesOf(doc);
  const values = await Promise.all(pages.map(async (page) => (await page.getAnnotations()).map(({ fieldValue }: { fieldValue: string }) => fieldValue)));
  close();
  expect(values).toEqual([['Maria'], ['Maria']]);
  expect(password).toBe(typed || null);

  expect(await isRead(bytes)).toBe(true);
  const written = await load(bytes, password, { pages: pages.map(({ ref }) => ref) });
  expect(written.getForm().getFields()).toHaveLength(2);
});

test('a form with nothing wrong in it is worked on as it came', async () => {
  const file = form('(city)');
  const { bytes, close } = await openDocument(file);
  close();
  expect(bytes === file).toBe(true);
});

test('a form that cannot be mended is opened as it is', async () => {
  // Nobody can say what this field is.
  const file = asBytes(asText(form('null')).replace('7 0 obj\n<<', '7 0 obj\n)<'));
  const { doc, bytes, close } = await openDocument(file);
  close();
  expect(doc.numPages).toBe(2);
  expect(bytes === file).toBe(true);
});

test.each(['null', '[1]'])('a field called %s that the form does not list does no harm in a new file either, where the form lists all of them', async (name) => {
  const file = form(name, {}, '6 0 R');
  expect(await isRead(file)).toBe(true);

  const result = await PDFDocument.create();
  const copier = new PageCopier(result);
  copier.copy(await load(file, null), [0, 1]).forEach((page) => result.addPage(page));
  copier.finish();
  expect(result.getForm().getFields()).toHaveLength(2);
  expect(await isRead(await result.save())).toBe(true);
});
