import { PDFArray, PDFDict, PDFDocument, PDFName, type PDFHexString, type PDFString } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test } from 'vitest';
import { rawPages, rawPdf, stream, type Stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { fillIn } from '../../../packages/pdf/test/fillIn.ts';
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

/** A new file with pages of others, each given by the number of its file and its own. `stopped` is told the same of those on which a form stopped. */
const put = (files: Uint8Array[], pages: [file: number, page: number][], stopped?: (pages: string[]) => void): Promise<Uint8Array> => assemble(
  new Map(files.map((bytes, index) => [String(index + 1), { kind: 'pdf', bytes, password: null }])),
  pages.map(([file, page]): Page => ({ id: `${file}:${page}`, source: String(file), index: page - 1, turn: 0 })),
  undefined, undefined, undefined, (on) => stopped?.(on.map(({ id }) => id)),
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

describe('a form that calculates', () => {
  /** What a field does when something is filled in. In a PDF a text stands in brackets. */
  const script = (code: string) => `<< /S /JavaScript /JS (${code.replace(/[\\()]/g, '\\$&')}) >>`;
  const calculating = (code: string, more = '') => `${more} /AA << /C ${script(code)} >>`;
  const product = calculating('AFSimple_Calculate("PRD", new Array ("price", "qty"));', '/Ff 1');
  /** The fields that work themselves out, by their places in the list. */
  const order = (...places: number[]) => ({ says: `/CO [${places.map((place) => `${20 + place} 0 R`).join(' ')}]` });
  const invoice = form([[1, 'price'], [1, 'qty'], [1, 'total', product]], order(2));

  test('goes on doing so', async () => {
    const stopped: string[] = [];
    const made = await put([invoice], [[1, 1]], (pages) => stopped.push(...pages));
    expect(await fillIn(made, [['price', '12'], ['qty', '5']])).toEqual({ price: '12', qty: '5', total: '60' });
    expect(stopped).toEqual([]);
  });

  test('goes on with its own numbers if there are two', async () => {
    const made = await put([invoice, invoice], [[1, 1], [2, 1]]);
    expect(await fillIn(made, [['price', '12'], ['qty', '5'], ['price_2', '3'], ['qty_2', '4']]))
      .toEqual({ price: '12', qty: '5', total: '60', price_2: '3', qty_2: '4', total_2: '12' });
  });

  test('does it in the same order', async () => {
    const sum = (...names: string[]) => calculating(`AFSimple_Calculate("SUM", new Array (${names.map((name) => `"${name}"`).join(', ')}));`);
    const file = form([[1, 'total', sum('net', 'post')], [1, 'net', sum('a', 'b')], [1, 'a', '/V (1)'], [1, 'b'], [1, 'post', '/V (5)']], order(1, 0));
    expect(await fillIn(await put([file], [[1, 1]]), [['b', '2']])).toMatchObject({ net: '3', total: '8' });
  });

  test('does not add up what is left of the numbers, and the page is named', async () => {
    const sum = calculating('/** BVCALC food + heating EVCALC **/ event.value = getField("food").value + getField("heating").value;', '/V (700) /Ff 1');
    const file = form([[1, 'food', '/V (100)'], [1, 'sum', sum], [2, 'heating', '/V (600)'], [2, 'twice', calculating('event.value = 2 * getField("heating").value')]], order(1, 3));
    const stopped: string[] = [];
    const made = await put([file], [[1, 1]], (pages) => stopped.push(...pages));
    expect(await fillIn(made, [['food', '50']])).toEqual({ food: '50', sum: '700' });
    expect(stopped).toEqual(['1:1']);
    // Somebody has to put the right number there by hand.
    const doc = await getDocument({ data: made.slice(), verbosity: 0 }).promise;
    expect((await (await doc.getPage(1)).getAnnotations()).map(({ readOnly }) => readOnly)).toEqual([false, false]);
    // What there was on the other page is nobody's business.
    const plain = await (await PDFDocument.load(made)).save({ useObjectStreams: false });
    expect(Buffer.from(plain).toString('latin1')).not.toMatch(/heating|68656174696e67/i);
    // That page by itself has all that it needs.
    expect(await fillIn(await put([file], [[1, 2]]), [['heating', '8']])).toEqual({ heating: '8', twice: '16' });
  });

  test('does so by a script that puts names together only if nothing else is there', async () => {
    const all = calculating('var sum = 0; for (var i = 1; getField("row" + i); i++) sum += Number(getField("row" + i).value); event.value = sum;');
    const rows = (count: number) => Array.from({ length: count }, (_, index): Sketch => [1, `row${index + 1}`, '/V (1)']);
    const short = form([...rows(2), [1, 'sum', all], [2, 'name']], order(2));
    const long = form([...rows(4), [1, 'sum', all]], order(4));
    const stopped: string[][] = [];
    const filled = async (pages: [number, number][]) => fillIn(await put([short, long], pages, (on) => stopped.push(on)), [['row1', '2']]);
    expect(await filled([[1, 1], [1, 2]])).toMatchObject({ sum: '3' });
    expect(stopped).toEqual([]);
    // Otherwise it would go on with the third row of the other form.
    expect(await filled([[1, 1], [1, 2], [2, 1]])).toMatchObject({ sum: '', sum_2: '' });
    // And here one of the rows may have been on the other page.
    expect(await filled([[1, 1]])).toMatchObject({ sum: '' });
    expect(stopped).toEqual([['1:1', '2:1'], ['1:1']]);
  });

  test('stops if it does so by what the whole document has, or another page', async () => {
    const own = calculating('event.value = withTax(getField("net").value);');
    const file = (catalog: string, page: string) => {
      const sketches: Sketch[] = [[1, 'net'], [1, 'gross', own], [2, 'name', page]];
      return form(sketches, { ...order(1), says: `${order(1).says} >> ${catalog} /Lang (en) /ViewerPreferences <<` });
    };
    const makes = script('function withTax(net) { return net * 1.2; }');
    for (const one of [file(`/Names << /JavaScript << /Names [(a) ${makes}] >> >>`, ''), file(`/OpenAction ${makes}`, ''), file('', `/AA << /Fo ${makes} >>`)]) {
      const stopped: string[] = [];
      const made = await put([one], [[1, 1]], (pages) => stopped.push(...pages));
      expect(await fillIn(made, [['net', '10']])).toEqual({ net: '10', gross: '' });
      expect(stopped).toEqual(['1:1']);
    }
  });

  test('of several fields of one name goes on with those that are left', async () => {
    const file = form([[1, 'price'], [1, 'qty'], [1, 'total', product], [2, 'total', product], [2, 'price']], order(3));
    expect(await fillIn(await put([file], [[1, 1]]), [['price', '2'], ['qty', '4']])).toMatchObject({ total: '8' });
  });

  test('a button clears its own form and no other', async () => {
    const button = (action: string) => `/FT /Btn /Ff 65536 /A << /S /ResetForm ${action} >>`;
    const files = ['', '/Fields [(name) 22 0 R]'].map((fields) => form([[1, 'name', '/V (Maria)'], [1, 'clear', button(fields)], [1, 'town', '/V (Varna)']]));
    for (const [first, second] of [files, [...files].reverse()] as [Uint8Array, Uint8Array][]) {
      const saved = (await PDFDocument.load(await put([first, second], [[1, 1], [2, 1]]))).getForm();
      const cleared = ['clear', 'clear_2'].map((button) => {
        const list = saved.getButton(button).acroField.dict.lookup(PDFName.of('A'), PDFDict).lookup(PDFName.of('Fields'), PDFArray);
        return list.asArray().map((_, index) => {
          const entry = list.lookup(index);
          return ((entry instanceof PDFDict ? entry.lookup(PDFName.of('T')) : entry) as PDFString | PDFHexString).decodeText();
        }).filter((name) => !name.startsWith('clear'));
      });
      expect(cleared).toEqual([['name', 'town'], ['name_2', 'town_2']]);
    }
  });
});
