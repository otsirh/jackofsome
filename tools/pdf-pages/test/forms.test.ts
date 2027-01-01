import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test } from 'vitest';
import { rawPages, rawPdf, stream, type Stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { assemble } from '../src/engine/assemble.ts';
import type { Page } from '../src/engine/pages.ts';

/** A field of a sample: the page that it is on, its name, and what else its dictionary says. It is for a text, unless that says otherwise. */
type Sketch = [page: number, name: string, says?: string];

/** A form written by hand. Its fields are the objects from 20 on. `says` is what else the form says of itself. */
function form(sketches: Sketch[], { says = '', objects = {} }: { says?: string; objects?: Record<number, string | Stream> } = {}): Uint8Array {
  const pages = Array.from({ length: Math.max(...sketches.map(([page]) => page)) }, (_, index) => index + 1);
  const refs = (page?: number) => sketches.flatMap(([own], index) => (page === undefined || own === page ? [`${20 + index} 0 R`] : [])).join(' ');
  return rawPdf('form.pdf', {
    ...rawPages(pages.map((page) => `Page ${page}`)),
    1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [${refs()}] ${says} >> >>`,
    ...Object.fromEntries(pages.map((page) => [2 + 2 * page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources 3 0 R /Contents ${3 + 2 * page} 0 R /Annots [${refs(page)}] >>`])),
    ...Object.fromEntries(sketches.map(([, name, more = ''], index) =>
      [20 + index, `<< /Type /Annot /Subtype /Widget ${more.includes('/FT') ? '' : '/FT /Tx'} /T (${name}) /Rect [0 ${150 - 20 * index} 90 ${165 - 20 * index}] ${more} >>`])),
    ...objects,
  }).bytes;
}

/** A new file with pages of others, each given by the number of its file and its own. */
const put = (files: Uint8Array[], pages: [file: number, page: number][]): Promise<Uint8Array> => assemble(
  new Map(files.map((bytes, index) => [String(index + 1), { kind: 'pdf', bytes, password: null }])),
  pages.map(([file, page]): Page => ({ id: `${file}:${page}`, source: String(file), index: page - 1, turn: 0 })),
);

/** What the fields on each page are called, and what is filled in. */
async function fieldsOn(bytes: Uint8Array): Promise<string[][]> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: doc.numPages }, async (_, index) =>
    (await (await doc.getPage(index + 1)).getAnnotations()).map(({ fieldName, fieldValue }) => (fieldValue ? `${fieldName}: ${fieldValue}` : fieldName))));
}

describe('fields of one name', () => {
  test('stay one field within a file, as they were', async () => {
    const file = form([[1, 'name'], [1, 'name'], [1, 'town', '/V (Varna)'], [2, 'name'], [2, 'town', '/V (Varna)']]);
    expect(await fieldsOn(await put([file], [[1, 1], [1, 2]]))).toEqual([['name', 'name', 'town: Varna'], ['name', 'town: Varna']]);
  });

  test('are told apart if the file was put together from filled copies, also where both say the same', async () => {
    const file = form([[1, 'name', '/V (Maria)'], [1, 'town', '/V (Varna)'], [2, 'name', '/V (Ivan)'], [2, 'town', '/V (Varna)'], [3, 'name'], [3, 'town']]);
    expect(await fieldsOn(await put([file], [[1, 1], [1, 2], [1, 3]]))).toEqual([['name: Maria', 'town: Varna'], ['name_2: Ivan', 'town_2: Varna'], ['name_3', 'town_3']]);
    // The first one in the new file keeps its names.
    expect(await fieldsOn(await put([file], [[1, 2], [1, 1]]))).toEqual([['name: Ivan', 'town: Varna'], ['name_2: Maria', 'town_2: Varna']]);
  });

  test('and boxes side by side stay a choice of which one is ticked', async () => {
    const box = (state: string) => `/FT /Btn /V /${state} /AS /${state} /AP << /N << /${state === 'Off' ? 'No' : state} 10 0 R /Off 10 0 R >> >>`;
    const objects = { 10: stream('0 0 9 9 re f', '/Type /XObject /Subtype /Form /BBox [0 0 9 9]') };
    const file = form([[1, 'insured', box('Yes')], [1, 'insured', box('Off')], [1, 'name']], { objects });
    expect(await fieldsOn(await put([file], [[1, 1]]))).toEqual([['insured: Yes', 'insured: Off', 'name']]);
  });

  test('that hold others keep them together, also if only one of these is there twice', async () => {
    const twice = form([[1, 'person.name'], [1, 'person.town']]);
    expect(await fieldsOn(await put([form([[1, 'person.name']]), twice], [[1, 1], [2, 1]]))).toEqual([['person.name'], ['person_2.name', 'person_2.town']]);
  });
});
