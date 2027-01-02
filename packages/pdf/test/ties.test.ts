import { PDFArray, PDFDict, PDFDocument, PDFName, type PDFObject } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import './ownWorker.ts';
import { describe, expect, test } from 'vitest';
import { unpackPdf } from '../../e2e/src/readPdf.ts';
import { rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';
import { PageCopier } from '../src/copy/pages.ts';
import { load } from '../src/write.ts';

// A page is tied to others by its comments, its fields and by what it does. None of that may bring anything along from a page that
// is left out, and nothing of the page itself may be lost over it.

const n = PDFName.of;
type Objects = Parameters<typeof rawPdf>[1];

/** Two pages. Everything on the second one is called LEFT something. `first` and `second` are what the two have besides their texts. */
const two = (first: string, second: string, more: Objects = {}, catalog = ''): Objects => ({
  1: `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`, 2: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 200 200] /Resources << /Font << /F1 5 0 R >> >> >>',
  3: `<< /Type /Page /Parent 2 0 R /Contents 6 0 R ${first} >>`, 4: `<< /Type /Page /Parent 2 0 R /Contents 7 0 R ${second} >>`, 5: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  6: stream('BT /F1 12 Tf 10 100 Td (KEPTTEXT) Tj ET'), 7: stream('BT /F1 12 Tf 10 100 Td (LEFTTEXT) Tj ET'), ...more,
});

/** A new file with these pages of one written by hand: what pdf.js makes of it, what is in it, and all words of ours that are anywhere in it. */
async function keep(objects: Objects, indexes = [0]) {
  const source = await load(rawPdf('two.pdf', objects).bytes, null, { pages: [{ num: 3, gen: 0 }, { num: 4, gen: 0 }] });
  const result = await PDFDocument.create();
  const copier = new PageCopier(result);
  for (const page of copier.copy(source, indexes)) result.addPage(page);
  copier.finish();
  const bytes = await result.save();
  const shown = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const notes = await Promise.all(indexes.map(async (_, index) => (await shown.getPage(index + 1)).getAnnotations()));
  await shown.loadingTask.destroy();
  const words = [...new Set(unpackPdf({ bytes }).match(/(?:KEPT|LEFT)[A-Z]+/g))].sort();
  return { words, notes, form: (await PDFDocument.load(bytes)).catalog.lookupMaybe(n('AcroForm'), PDFDict) };
}

describe('nothing comes along of a comment on a page that is left out', () => {
  const window = (more: string) => `<< /Type /Annot /Subtype /Popup /Rect [0 0 50 50] ${more} >>`;
  const comment = (more = '') => `<< /Type /Annot /Subtype /Text /Rect [0 0 20 20] /Contents (LEFTNOTE) /T (LEFTAUTHOR) ${more} >>`;
  test.each<[string, Objects]>([
    ['when its window is on the page that is kept', two('/Annots [10 0 R]', '/Annots [11 0 R]', { 10: window('/Parent 11 0 R'), 11: comment('/Popup 10 0 R') })],
    ['when it is on no page any more, and only its window is', two('/Annots [10 0 R]', '', { 10: window('/Parent 11 0 R'), 11: comment() })],
    ['when a stamp says that it hangs on it', two('/Annots [10 0 R]', '/Annots [11 0 R]', { 10: '<< /Type /Annot /Subtype /Stamp /Rect [0 0 50 50] /Parent 11 0 R >>', 11: comment() })],
    ['when a field says so', two('/Annots [10 0 R]', '/Annots [11 0 R]', { 10: '<< /Type /Annot /Subtype /Widget /FT /Tx /T (KEPTFIELD) /Rect [0 0 50 50] /Parent 11 0 R >>', 11: comment() })],
    ['when another comment opens its window', two('/Annots [10 0 R 12 0 R]', '/Annots [11 0 R]', {
      10: window('/Parent 11 0 R'), 11: comment('/Popup 10 0 R'), 12: '<< /Type /Annot /Subtype /Text /Rect [0 0 20 20] /Contents (KEPTNOTE) /Popup 10 0 R >>',
    })],
    ['when another comment opens it, and no page lists it', two('/Annots [12 0 R]', '', {
      10: window('/Parent 11 0 R'), 11: comment('/Popup 10 0 R'), 12: '<< /Type /Annot /Subtype /Text /Rect [0 0 20 20] /Contents (KEPTNOTE) /Popup 10 0 R >>',
    })],
  ])('%s', async (_, objects) => {
    const { words, notes: [notes] } = await keep(objects);
    expect(words.filter((word) => word.startsWith('LEFT'))).toEqual([]);
    expect(words).toContain('KEPTTEXT');
    // Alone it has nothing to show.
    expect(notes!.filter(({ subtype }) => subtype === 'Popup')).toEqual([]);
  });
});

test.each([['both say so', '/Parent 11 0 R', '/Popup 10 0 R'], ['only the window does', '/Parent 11 0 R', ''], ['only the comment does', '', '/Popup 10 0 R']])(
  'a comment keeps its window if %s', async (_, above, opens) => {
    const { words, notes: [notes] } = await keep(two('/Annots [10 0 R 11 0 R]', '', {
      10: `<< /Type /Annot /Subtype /Popup /Rect [0 0 50 50] ${above} >>`, 11: `<< /Type /Annot /Subtype /Text /Rect [0 0 20 20] /Contents (KEPTNOTE) /T (KEPTAUTHOR) ${opens} >>`,
    }), [0, 0]);
    expect(words).toEqual(['KEPTAUTHOR', 'KEPTNOTE', 'KEPTTEXT']);
    expect(notes!.map(({ subtype }) => subtype).sort()).toEqual(['Popup', 'Text']);
  });

// To pdf.js a comment of a group says what the first one of the group says. Without that one it would not open its window at all.
test('a comment says what it says itself once the one that it went together with is left out', async () => {
  const { words, notes: [notes] } = await keep(two('/Annots [10 0 R 11 0 R]', '/Annots [12 0 R]', {
    10: '<< /Type /Annot /Subtype /Popup /Rect [0 0 50 50] /Parent 11 0 R >>', 11: '<< /Type /Annot /Subtype /Text /Rect [0 0 20 20] /Contents (KEPTNOTE) /Popup 10 0 R /IRT 12 0 R /RT /Group >>',
    12: '<< /Type /Annot /Subtype /Text /Rect [0 0 20 20] /Contents (LEFTNOTE) >>',
  }));
  expect(words).toEqual(['KEPTNOTE', 'KEPTTEXT']);
  expect(notes!.map(({ subtype, contentsObj }) => [subtype, contentsObj.str]).sort()).toEqual([['Popup', 'KEPTNOTE'], ['Text', 'KEPTNOTE']]);
});

describe('the name of a place on a page that is left out stays behind', () => {
  const named = '/Names << /Dests << /Names [(LEFTPLACE) [4 0 R /Fit]] >> >>';
  const go = '<< /S /GoTo /D (LEFTPLACE) >>';
  test.each<[string, Objects]>([
    ['if the page goes there when it is opened', two(`/AA << /O ${go} /C << /S /URI /URI (https://KEPTURI.example) >> >>`, '', {}, named)],
    ['if it does so after something else', two(`/AA << /O << /S /URI /URI (https://KEPTURI.example) /Next [${go}] >> >>`, '', {}, named)],
    ['if it is the title of an article', two('/AA << /O << /S /Thread /D (LEFTARTICLE) /Next << /S /URI /URI (https://KEPTURI.example) >> >> >>', '', {}, '/Threads [<< /I << /Title (LEFTARTICLE) >> >>]')],
    ['if it is a step of a presentation', two('/PresSteps << /Type /NavNode /NA << /S /URI /URI (https://KEPTURI.example) >> /Next 10 0 R >>', '', { 10: `<< /Type /NavNode /PA ${go} /Prev 10 0 R >>` }, named)],
    ['if it is what a field above others does', two('/Annots [10 0 R]', '', {
      10: '<< /Type /Annot /Subtype /Widget /Rect [0 0 9 9] /Parent 11 0 R /AA << /E << /S /URI /URI (https://KEPTURI.example) >> >> >>', 11: `<< /FT /Tx /T (name) /Kids [10 0 R] /AA << /E ${go} >> >>`,
    }, named)],
  ])('%s', async (_, objects) => {
    expect((await keep(objects)).words).toEqual(['KEPTTEXT', 'KEPTURI']);
    // Kept twice, each of the two does the same.
    expect((await keep(objects, [0, 0])).words).toEqual(['KEPTTEXT', 'KEPTURI']);
  });

  test('but what leads to a page that is kept goes on leading there', async () => {
    const { words } = await keep(two(`/AA << /O ${go.replace('LEFT', 'KEPT')} >>`, '', {}, named.replace('LEFT', 'KEPT')), [0, 1]);
    // It says the page itself now, and not a name that the new file does not have.
    expect(words).toEqual(['KEPTTEXT', 'LEFTTEXT']);
  });
});

describe('a field', () => {
  const form = '/AcroForm << /Fields [10 0 R] /DA (/F1 9 Tf 0 g) /DR << /Font << /F1 5 0 R >> >> >>';
  const place = (more = '') => `<< /Type /Annot /Subtype /Widget /Rect [10 50 190 70] /F 4 ${more} >>`;
  const field = (more: string) => `<< /FT /Tx /T (Name) /V (KEPTVALUE) ${more} >>`;
  /** Of each field of the new form its name, its value, and how many places it has. */
  const fieldsIn = (form: PDFDict | undefined) => (form?.lookupMaybe(n('Fields'), PDFArray)?.asArray() ?? []).map((ref) => {
    const field = form!.context.lookup(ref, PDFDict);
    const said = (key: string) => (field.lookup(n(key)) as PDFObject & { decodeText?: () => string } | undefined)?.decodeText?.();
    return [said('T'), said('V'), field.lookupMaybe(n('Kids'), PDFArray)?.size() ?? 1];
  });

  // No standard gives a field such a number. That it has one does not make a page of it.
  test.each(['', '/Count 1', '/Count 0'])('has what is filled in on both pages if its page is kept twice (%s)', async (odd) => {
    const { notes } = await keep(two('/Annots [10 0 R]', '', { 10: place(`/FT /Tx /T (Name) /V (KEPTVALUE) ${odd}`) }, form), [0, 0]);
    expect(notes.map(([note]) => [note.fieldType, note.fieldName, note.fieldValue])).toEqual([['Tx', 'Name', 'KEPTVALUE'], ['Tx', 'Name', 'KEPTVALUE']]);
  });

  test('has its hint on both pages if its page is kept twice', async () => {
    const { notes } = await keep(two('/Annots [10 0 R]', '', { 10: place('/FT /Tx /T (f1_1) /TU (Your name)') }, form), [0, 0]);
    expect(notes.map(([note]) => note.alternativeText)).toEqual(['Your name', 'Your name']);
  });

  // A number or an empty text says nothing of the letters to pdf.js. Anything else counts, whatever it is.
  test.each([['0', 9], ['()', 9], ['null', 9], ['5', 0], ['(/F1 7 Tf)', 7]])('has letters of the same size as before if it says %s of them', async (says, size) => {
    const objects = two('/Annots [10 0 R 11 0 R]', '', { 10: place(`/FT /Tx /T (a) /DA ${says}`), 11: place('/Parent 12 0 R'), 12: `<< /FT /Tx /T (b) /DA ${says} /Kids [11 0 R] >>` }, form);
    const { notes: [notes] } = await keep(objects);
    expect(notes!.map(({ defaultAppearanceData }) => defaultAppearanceData.fontSize)).toEqual([size, size]);
  });

  const LISTED: [string, string][] = [['each of its places', '/Kids [11 0 R 12 0 R]'], ['none of its places', ''], ['an empty list of them', '/Kids []'], ['another place', '/Kids [13 0 R]'], ['only one of them', '/Kids [12 0 R]']];
  test.each(LISTED)('is in the new form if it lists %s', async (_, kids) => {
    const objects = two('/Annots [11 0 R 12 0 R]', '/Annots [13 0 R]', { 10: field(kids), 11: place('/Parent 10 0 R'), 12: place('/Parent 10 0 R'), 13: place('/Parent 10 0 R') }, form);
    const { form: made } = await keep(objects);
    // By two places it is one field, and whoever fills in one of them fills in the other.
    expect(fieldsIn(made)).toEqual([['Name', 'KEPTVALUE', 2]]);
  });

  test.each([
    ['a part of another one', place('/FT /Tx /T (KEPTPART) /Parent 12 0 R')], ['a comment that another one lists too', place().replace('Widget', 'Stamp /T (KEPTPART)')],
  ])('is known to be left out also if it lists %s', async (_, other) => {
    const adds = 'event.value = this.getField("Name").value; // KEPTSCRIPT';
    const { words } = await keep(two('/Annots [11 0 R 14 0 R]', '/Annots [13 0 R]', {
      10: field('/Kids [11 0 R]'), 13: place('/Parent 10 0 R'), 12: '<< /T (KEPTWHOLE) /Kids [11 0 R] >>', 11: other,
      14: place(`/FT /Tx /T (KEPTSUM) /AA << /C << /S /JavaScript /JS (${adds}) >> >>`),
    }, form.replace('[10 0 R]', '[12 0 R 10 0 R 14 0 R]')));
    expect(words).toContain('KEPTPART');
    expect(words).not.toContain('KEPTSCRIPT');
  });

  const between = (kid: number, more = '') => `<< /Kids [${kid} 0 R] ${more} >>`;
  test.each([
    ['its place', { 10: field('/Kids [11 0 R 13 0 R]'), 11: place(), 13: place('/TU (LEFTHINT)') }],
    ['a field between the two', { 10: field('/Kids [12 0 R 14 0 R]'), 11: place('/Parent 12 0 R'), 12: between(11), 13: place('/Parent 14 0 R'), 14: between(13, '/TU (LEFTHINT)') }],
  ])('keeps its name and its value if only its own list says that %s belongs to it', async (_, fields) => {
    const { words, form: made } = await keep(two('/Annots [11 0 R]', '/Annots [13 0 R]', fields, form));
    expect(fieldsIn(made)).toEqual([['Name', 'KEPTVALUE', 1]]);
    expect(words.filter((word) => word.startsWith('LEFT'))).toEqual([]);
  });

  test('says the same as before if its place does not say that it belongs to it', async () => {
    const { notes } = await keep(two('/Annots [11 0 R]', '', { 10: field('/Kids [11 0 R]'), 11: place() }, form), [0, 0]);
    const same = { fieldType: 'Tx', fieldValue: 'KEPTVALUE', defaultAppearanceData: { fontSize: 9 } };
    expect(notes.flat()).toMatchObject([{ fieldName: 'Name', ...same }, same]);
  });

  test.each(LISTED)('is found by what adds it up if it lists %s', async (_, kids) => {
    const adds = 'event.value = this.getField("Name").value; // KEPTSCRIPT';
    const objects = (pages: [string, string]) => two(...pages, {
      10: field(kids), 11: place('/Parent 10 0 R'), 12: place('/Parent 10 0 R'), 13: place('/Parent 10 0 R'), 14: place(`/FT /Tx /T (KEPTSUM) /AA << /C << /S /JavaScript /JS (${adds}) >> >>`),
    }, form);
    // It is on the page that is kept, and then on the other one.
    expect((await keep(objects(['/Annots [14 0 R 11 0 R 12 0 R]', '/Annots [13 0 R]']))).words).toContain('KEPTSCRIPT');
    expect((await keep(objects(['/Annots [14 0 R]', '/Annots [11 0 R 12 0 R 13 0 R]']))).words).not.toContain('KEPTSCRIPT');
  });
});
