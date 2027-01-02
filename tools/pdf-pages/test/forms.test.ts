import { PDFArray, PDFDict, PDFDocument, PDFName, type PDFHexString, type PDFString } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { rawPages, rawPdf, stream, type Stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { xfaForm } from '../../../packages/e2e/src/samples/xfaForm.ts';
import { fillIn } from '../../../packages/pdf/test/fillIn.ts';
import { assemble } from '../src/engine/assemble.ts';
import type { Page, StillThereError } from '../src/engine/pages.ts';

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

describe('a form that is written down a second time, as XFA', () => {
  const office = (name: string) => xfaForm([['form[0].#subform[0].Name[0]'], ['form[0].#subform[0].Town[0]', '/DV (Sofia)']], `<form><Name>${name}</Name><Town/></form>`);

  test('keeps what was filled in only there', async () => {
    const [name, town] = ['form[0].#subform[0].Name[0]', 'form[0].#subform[0].Town[0]'];
    expect(await fieldsOn(await put([office('Maria')], [[1, 2], [1, 1]]))).toEqual([[], [`${name}: Maria`, town]]);
  });

  test('and is told apart from another copy of it that says something else', async () => {
    const [, first, , second] = await fieldsOn(await put([office('Maria'), office('Ivan')], [[1, 2], [1, 1], [2, 2], [2, 1]]));
    expect([first![0], second![0]]).toEqual(['form[0].#subform[0].Name[0]: Maria', expect.stringMatching(/^form.*: Ivan$/)]);
    expect(second![0]!.replace('Ivan', 'Maria')).not.toBe(first![0]);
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

  test('is named if the whole document put something into its fields', async () => {
    const stops = async (says: string, ...pages: number[]) => {
      const file = form([[1, 'name'], [2, 'date.day'], [2, 'date.month']], { says: `>> ${says} /ViewerPreferences <<` });
      let stopped: string[] = [];
      await put([file], pages.map((page) => [1, page]), (on) => (stopped = on));
      return stopped;
    };
    const opened = script('this.getField("date.day").value = "1";');
    for (const says of [`/OpenAction ${opened}`, `/Names << /JavaScript << /Names [(a) ${opened}] >> >>`, `/AA << /WP ${opened} >>`]) {
      expect([await stops(says, 1, 2), await stops(says, 1)]).toEqual([['1:2'], []]);
    }
    expect(await stops(`/OpenAction ${script('this.getField("date").readonly = true;')}`, 1, 2)).toEqual(['1:2']);
    // Nobody can say which ones it may be.
    expect(await stops(`/OpenAction ${script('this.getField("da" + "te").readonly = true;')}`, 1, 2)).toEqual(['1:1', '1:2']);
    expect(await stops(`/OpenAction ${script('app.alert("Welcome");')}`, 1, 2)).toEqual([]);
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

describe('what fields are filled in with', () => {
  const font = (base: string, more = '') => `<< /Type /Font /Subtype /Type1 /BaseFont /${base} ${more} >>`;
  const lists = (...fonts: [name: string, font: string][]) => `/DR << /Font << ${fonts.map(([name, font]) => `/${name} ${font}`).join(' ')} >> >>`;
  const style = (name: string) => `/DA (/${name} 12 Tf 0 g)`;
  const both = (first: Uint8Array, second: Uint8Array) => put([first, second], [[1, 1], [2, 1]]);

  /** Of each field and of each note on the pages, which font a reader takes for it, and under which name. Nothing if it has to look for one itself. */
  async function fontsIn(made: Uint8Array): Promise<string[]> {
    const doc = await PDFDocument.load(made);
    const fonts = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict).lookup(PDFName.of('DR'), PDFDict).lookupMaybe(PDFName.of('Font'), PDFDict);
    const used = new Set<PDFName>();
    const said = doc.getPages().flatMap(({ node }) => node.Annots()!.asArray().map((_, index) => {
      let dict: PDFDict | undefined = node.Annots()!.lookup(index, PDFDict);
      while (!dict!.has(PDFName.of('DA'))) dict = dict!.lookup(PDFName.of('Parent'), PDFDict);
      const name = PDFName.of((dict!.lookup(PDFName.of('DA')) as PDFString | PDFHexString).decodeText().match(/^\/(\S+) 12 Tf 0 g$/)![1]!);
      used.add(name);
      return `${name} ${fonts?.lookupMaybe(name, PDFDict)?.get(PDFName.of('BaseFont')) ?? 'nothing'}`;
    }));
    // Nothing is there that no field says.
    expect(fonts?.keys().filter((name) => !used.has(name)) ?? []).toEqual([]);
    return said;
  }

  test('is the font of their own form, if another one has the same name', async () => {
    const text = form([[1, 'name'], [1, 'town', style('F1')]], { says: `${style('F1')} ${lists(['F1', font('Helvetica')])}` });
    const signs = form([[1, 'name'], [1, 'town', style('F1')]], { says: `${style('F1')} ${lists(['F1', '9 0 R'])}`, objects: { 9: font('ZapfDingbats') } });
    expect(await fontsIn(await both(text, signs))).toEqual(['/F1 /Helvetica', '/F1 /Helvetica', '/F1_2 /ZapfDingbats', '/F1_2 /ZapfDingbats']);
    // A third one has the same as the second. And the order of the files is not the order of the fonts.
    expect(await fontsIn(await put([signs, text, signs], [[1, 1], [2, 1], [3, 1]])))
      .toEqual([...Array(2).fill('/F1 /ZapfDingbats'), ...Array(2).fill('/F1_2 /Helvetica'), ...Array(2).fill('/F1 /ZapfDingbats')]);
  });

  test('is one font if it is the same in both', async () => {
    const own = (first: number, name = '') => ({
      says: `${style('Helv#20Bold')} ${lists(['Helv#20Bold', `${first} 0 R`])}`,
      objects: { [first]: font('Helvetica', `${name} /Encoding ${first + 1} 0 R /ToUnicode ${first + 2} 0 R`), [first + 1]: '<< /Type /Encoding /Differences [24 /breve /caron] >>', [first + 2]: stream('1 begincmap endcmap') },
    });
    const [one, same, other] = [own(40), own(50), own(60, '/FirstChar 0')].map((more) => form([[1, 'name']], more)) as [Uint8Array, Uint8Array, Uint8Array];
    expect(await fontsIn(await both(one, same))).toEqual(['/Helv#20Bold /Helvetica', '/Helv#20Bold /Helvetica']);
    expect(await fontsIn(await both(one, other))).toEqual(['/Helv#20Bold /Helvetica', '/Helv#20Bold_2 /Helvetica']);
  });

  test('stays behind with the fields that it is for, if it has only their letters', async () => {
    const inside = (base: string) => font(base, '/FontDescriptor << /Type /FontDescriptor /FontFile2 9 0 R >>');
    const wide = '<< /Type /Font /Subtype /Type0 /BaseFont /Wide /DescendantFonts [<< /FontDescriptor << /FontFile3 9 0 R >> >>] >>';
    const drawn = '<< /Type /Font /Subtype /Type3 /BaseFont /Drawn /CharProcs << /a 9 0 R >> >>';
    const fields: Sketch[] = [[1, 'name', style('Own')], [1, 'town'], [2, 'heating', style('Other')], [2, 'rent', style('Wide')], [2, 'mark', style('Drawn')], [3, 'note', `${style('Own')} /RV (<p style="font-family:Other">Maria</p>)`]];
    const file = form(fields, {
      says: `${style('OfAll')} ${lists(['Own', inside('Own')], ['Other', inside('Other')], ['Wide', wide], ['Drawn', drawn], ['OfAll', inside('OfAll')], ['Helv', font('Helvetica')])}`,
      objects: { 9: stream('letters') },
    });
    const listed = async (...pages: number[]) => {
      // Nobody can read what is in these fonts. So they stay as they are, and the tool asks whether the file is to have them.
      const doc = await PDFDocument.load(await put([file], pages.map((page) => [1, page])).catch(({ bytes }: StillThereError) => bytes));
      return doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict).lookup(PDFName.of('DR'), PDFDict).lookup(PDFName.of('Font'), PDFDict).keys().map(String).sort();
    };
    // A reader may turn to one that is not in the file for letters that the field's own lacks, and it tells none.
    expect(await listed(1)).toEqual(['/Helv', '/OfAll', '/Own']);
    expect(await listed(2)).toEqual(['/Drawn', '/Helv', '/Other', '/Wide']);
    // A text with styles in it names fonts in another way.
    for (const pages of [[1, 2], [3]]) expect(await listed(...pages)).toEqual(['/Drawn', '/Helv', '/OfAll', '/Other', '/Own', '/Wide']);
  });

  test('is not the font of another form, where their own has none of that name', async () => {
    const [signs, none] = [form([[1, 'name', style('F1')]], { says: lists(['F1', font('ZapfDingbats')]) }), form([[1, 'name', style('F1')]])];
    expect(await fontsIn(await both(signs, none))).toEqual(['/F1 /ZapfDingbats', '/F1_2 nothing']);
    expect(await fontsIn(await both(none, signs))).toEqual(['/F1 nothing', '/F1_2 /ZapfDingbats']);
    // Readers find this one in how the field looks.
    const shown = form([[1, 'name', `${style('F1')} /AP << /N 30 0 R >>`]], { objects: { 30: stream('BT /F1 12 Tf (Maria) Tj ET', `/Type /XObject /Subtype /Form /BBox [0 0 9 9] /Resources << /Font << /F1 ${font('Courier')} >> >>`) } });
    expect((await fontsIn(await both(signs, shown)))[1]).toBe('/F1 /ZapfDingbats');
  });

  test('is right for a note, for the parts of a field and for colours too', async () => {
    const file = (base: string, gray: number) => form([[1, 'name', style('F1')]], {
      says: `${lists(['F1', font(base)]).replace(/>>$/, `/ColorSpace << /C1 [/CalGray << /WhitePoint [1 1 1] /Gamma ${gray} >>] >> >>`)}`,
      objects: {
        4: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources 3 0 R /Contents 5 0 R /Annots [20 0 R 31 0 R 32 0 R] >>`,
        30: `<< /FT /Tx /T (parts) /DA (/F1 12 Tf /C1 cs 0.5 sc) /Kids [31 0 R] >>`,
        31: '<< /Type /Annot /Subtype /Widget /Rect [0 0 9 9] /Parent 30 0 R >>',
        32: `<< /Type /Annot /Subtype /FreeText /Rect [0 0 9 9] ${style('F1')} >>`,
      },
    });
    const doc = await PDFDocument.load(await both(file('Helvetica', 1), file('Courier', 2)));
    const says = doc.getPages().map(({ node }) => [0, 1, 2].map((index) => {
      const note = node.Annots()!.lookup(index, PDFDict);
      return ((note.lookup(PDFName.of('DA')) ?? note.lookup(PDFName.of('Parent'), PDFDict).lookup(PDFName.of('DA'))) as PDFString | PDFHexString).decodeText();
    }));
    expect(says).toEqual([['/F1 12 Tf 0 g', '/F1 12 Tf /C1 cs 0.5 sc', '/F1 12 Tf 0 g'], ['/F1_2 12 Tf 0 g', '/F1_2 12 Tf /C1_2 cs 0.5 sc', '/F1_2 12 Tf 0 g']]);
    const all = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict).lookup(PDFName.of('DR'), PDFDict);
    expect(Object.fromEntries(all.keys().map((kind) => [String(kind), all.lookup(kind, PDFDict).keys().map(String)])))
      .toEqual({ '/Font': ['/F1', '/F1_2'], '/ColorSpace': ['/C1', '/C1_2'] });
  });
});
