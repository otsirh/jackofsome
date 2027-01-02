import { PDFDict, PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test } from 'vitest';
import { stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { xfaForm } from '../../../packages/e2e/src/samples/xfaForm.ts';
import { shownIn } from '../../../packages/pdf/test/shownIn.ts';
import { exportPdf } from '../src/engine/export.ts';
import { writtenTexts } from '../src/engine/needed.ts';
import { drawnAnew, readPage } from '../src/engine/read.ts';
import type { FieldValue, FieldValues, Item, PageInfo, Widget, WrittenField } from '../src/engine/types.ts';
import { loadFont } from './font-files.ts';

const BOX = { 12: stream('0 0 20 20 re f', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]'), 13: stream('', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]') };
const TICK = '/FT /Btn /AS /Off /AP << /N << /1 12 0 R /Off 13 0 R >> >>';

/** Opens a form, fills in these fields, and puts these things on it. */
async function fill(bytes: Uint8Array, changes: FieldValues, items: Item[] = []) {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const [widgets, written, pages]: [Widget[], WrittenField[], PageInfo[]] = [[], [], []];
  const values: Record<string, FieldValue> = {};
  for (let index = 0; index < doc.numPages; index++) pages.push(await readPage(await doc.getPage(index + 1), index, widgets, values, written));
  const saved = await exportPdf({ bytes, password: null, pages, widgets, changes, items, loadFont, lang: 'en' });
  return { values, saved, drawn: writtenTexts({ widgets, redrawn: drawnAnew(written) }, items, changes) };
}

const hasXfa = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).catalog.lookup(PDFName.of('AcroForm'), PDFDict).has(PDFName.of('XFA'));

describe('a form that an office filled in, and only as XFA', () => {
  const NAME = 'form[0].#subform[0].Name[0]';
  const TOWN = 'form[0].#subform[0].Town[0]';
  const form = xfaForm([
    [NAME, '/AP << /N 13 0 R >>'], ['form[0].#subform[0].Address[0]', '/Ff 4096'], ['form[0].#subform[0].Country[0]', '/DV (Bulgaria)'],
    ['form[0].#subform[0].Kind[0]', '/FT /Ch /Ff 131072 /Opt [[(1) (Citizen)] [(2) (Visitor)]] /I [1]'], ['form[0].#subform[0].Agreed[0]', TICK],
    ['form[0].#subform[0].Number[0]', '/F 2'], [TOWN],
  ], '<form><Name>Мария Иванова</Name><Address>Shipka 12\n2nd floor</Address><Country/><Kind>1</Kind><Agreed>1</Agreed><Number>AB-17</Number><Town/></form>', { objects: BOX });

  test('keeps all of it when somebody fills in one more field', async () => {
    const { values, saved, drawn } = await fill(form, { [TOWN]: 'Varna' });
    expect(values).toMatchObject({ [NAME]: 'Мария Иванова', [TOWN]: '', 'form[0].#subform[0].Country[0]': '', 'form[0].#subform[0].Kind[0]': ['1'] });
    const expected = [
      ['Мария Иванова', 'Мария Иванова'], ['Shipka 12 / 2nd floor', 'Shipka 12\n2nd floor'], ['', ''], ['Citizen', ['1']], ['■', '1'], ['', 'AB-17'], ['Varna', 'Varna'],
    ];
    expect(await shownIn(saved)).toEqual(expected);
    // Also in programs that show a field only as the file draws it.
    const doc = await PDFDocument.load(saved);
    for (const field of doc.getForm().getFields()) expect(field.acroField.getWidgets().every(({ dict }) => dict.has(PDFName.of('AP')))).toBe(true);
    expect(await hasXfa(saved)).toBe(false);
    // The fonts for all of this are fetched as long as there is a connection.
    expect(drawn.sort()).toEqual(['AB-17', 'Citizen', 'Shipka 12\n2nd floor', 'Varna', 'Мария Иванова']);
  });

  test('and what somebody writes over it counts', async () => {
    const { saved } = await fill(form, { [NAME]: 'Ivan Petrov', 'form[0].#subform[0].Kind[0]': ['2'] });
    expect((await shownIn(saved)).map(([text]) => text)).toEqual(['Ivan Petrov', 'Shipka 12 / 2nd floor', '', 'Visitor', '■', '', '']);
  });

  test('is left as it is if only something is put on the page', async () => {
    const { saved, drawn } = await fill(form, {}, [{ id: 'mark', page: 1, kind: 'mark', mark: 'check', x: 100, y: 200, size: 14 }]);
    expect(await hasXfa(saved)).toBe(true);
    expect(await shownIn(saved)).toEqual(await shownIn(form));
    expect(drawn).toEqual([]);
  });
});

test('a field that is empty does not show what stands in another one of its name', async () => {
  const fields: [string, string?][] = [['form[0].Employer[0].Name[0]', '/V (Smith)'], ['form[0].Rehire[0].Name[0]']];
  const { values } = await fill(xfaForm(fields, '<form><Employer><Name>Smith</Name></Employer><Rehire><Name/></Rehire></form>'), {});
  expect(values).toEqual({ 'form[0].Employer[0].Name[0]': 'Smith', 'form[0].Rehire[0].Name[0]': '' });
});
