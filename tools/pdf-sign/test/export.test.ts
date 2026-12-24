import { degrees, PDFBool, PDFDocument, PDFHexString, PDFName, type PDFDict } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, test } from 'vitest';
import { exportPdf, UnsupportedCharactersError, type ExportInput } from '../src/engine/export.ts';
import { readPage } from '../src/engine/read.ts';
import { ASCENT, BASELINE, DESCENT, LINE_HEIGHT } from '../src/engine/text.ts';
import type { FieldValues, Item, PageInfo, Widget } from '../src/engine/types.ts';

const require = createRequire(import.meta.url);
const fontPath = require.resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf');
const font = new Uint8Array(readFileSync(fontPath));
const standardFontDataUrl = join(dirname(require.resolve('pdfjs-dist/package.json')), 'standard_fonts/');
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function read(bytes: Uint8Array, password = '') {
  const doc = await getDocument({ data: bytes.slice(), password, standardFontDataUrl, verbosity: 0 }).promise;
  const pages: PageInfo[] = [];
  const widgets: Widget[] = [];
  const values: Record<string, string | string[]> = {};
  for (let index = 0; index < doc.numPages; index++) {
    pages.push(await readPage(await doc.getPage(index + 1), index, widgets, values));
  }
  return { doc, pages, widgets, values };
}

async function run(bytes: Uint8Array, changes: FieldValues, items: Item[] = [], password = '') {
  const { pages, widgets } = await read(bytes, password);
  const input: ExportInput = { bytes, password, pages, widgets, changes, items, font };
  const result = await exportPdf(input);
  return { bytes: result, ...(await read(result)) };
}

/** Text on a page with the position of its baseline in view space. */
async function textOn(bytes: Uint8Array, pageNumber = 1) {
  const { doc } = await read(bytes);
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  return items.flatMap((item) => {
    if (!('str' in item) || item.str.trim() === '') return [];
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]) as [number, number];
    return [{ text: item.str, x, y }];
  });
}

/** What a reader draws for the form fields: flatten them into the page and read the text. */
async function drawnFieldText(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  doc.getForm().flatten({ updateFieldAppearances: false });
  return (await textOn(await doc.save())).map((item) => item.text).join(' ');
}

const appearanceStates = async (bytes: Uint8Array, name: string) => {
  const doc = await PDFDocument.load(bytes);
  return doc.getForm().getField(name).acroField.getWidgets().map((widget) => widget.getAppearanceState()?.decodeText());
};

describe('form fields', () => {
  test('Cyrillic text is stored and drawn', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    doc.getForm().createTextField('person.name').addToPage(page, { x: 50, y: 700, width: 200, height: 20 });
    const result = await run(await doc.save(), { 'person.name': 'Щерю Ъгълов №7' });

    expect(result.values['person.name']).toBe('Щерю Ъгълов №7');
    expect(await drawnFieldText(result.bytes)).toContain('Щерю Ъгълов №7');
  });

  test('NeedAppearances is dropped, and untouched fields still get drawn', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const form = doc.getForm();
    form.createTextField('a').addToPage(page, { x: 50, y: 700, width: 200, height: 20 });
    form.createTextField('b').addToPage(page, { x: 50, y: 600, width: 200, height: 20 });
    form.getField('b').acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('Стара стойност'));
    form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True);
    const result = await run(await doc.save({ updateFieldAppearances: false }), { a: 'Нова' });

    const saved = await PDFDocument.load(result.bytes);
    expect(saved.getForm().acroForm.dict.has(PDFName.of('NeedAppearances'))).toBe(false);
    const drawn = await drawnFieldText(result.bytes);
    expect(drawn).toContain('Нова');
    expect(drawn).toContain('Стара стойност');
  });

  test('radio buttons can be chosen and cleared', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const group = doc.getForm().createRadioGroup('sex');
    group.addOptionToPage('мъж', page, { x: 50, y: 700, width: 12, height: 12 });
    group.addOptionToPage('жена', page, { x: 90, y: 700, width: 12, height: 12 });
    const bytes = await doc.save();
    const ids = (await read(bytes)).widgets.map((widget) => widget.id);

    const chosen = await run(bytes, { sex: ids[1]! });
    expect(chosen.values.sex).toBe(ids[1]);
    const states = await appearanceStates(chosen.bytes, 'sex');
    expect(states[0]).toBe('Off');
    expect(states[1]).not.toBe('Off');

    const cleared = await run(chosen.bytes, { sex: '' });
    expect(cleared.values.sex).toBe('');
  });

  test('same-named checkboxes with different values act as one choice', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const box = doc.getForm().createCheckBox('answer');
    box.addToPage(page, { x: 50, y: 700, width: 12, height: 12 });
    box.addToPage(page, { x: 90, y: 700, width: 12, height: 12 });
    // Rename the second widget's "on" state, the way real forms do it.
    const second = box.acroField.getWidgets()[1]!;
    const normal = second.dict.lookup(PDFName.of('AP')) as PDFDict;
    const states = normal.lookup(PDFName.of('N')) as PDFDict;
    states.set(PDFName.of('No'), states.get(PDFName.of('Yes'))!);
    states.delete(PDFName.of('Yes'));
    const bytes = await doc.save({ updateFieldAppearances: false });
    const ids = (await read(bytes)).widgets.map((widget) => widget.id);

    const result = await run(bytes, { answer: ids[1]! });
    expect(result.values.answer).toBe(ids[1]);
    expect(await appearanceStates(result.bytes, 'answer')).toEqual(['Off', 'No']);
  });

  test('a dropdown stores the option value and draws its label', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const dropdown = doc.getForm().createDropdown('city');
    dropdown.addToPage(page, { x: 50, y: 700, width: 150, height: 20 });
    const pair = (value: string, label: string) => [PDFHexString.fromText(value), PDFHexString.fromText(label)];
    dropdown.acroField.dict.set(PDFName.of('Opt'), doc.context.obj([pair('SOF', 'София'), pair('VAR', 'Варна')]));
    const result = await run(await doc.save({ updateFieldAppearances: false }), { city: ['VAR'] });

    expect(result.values.city).toEqual(['VAR']);
    expect(await drawnFieldText(result.bytes)).toContain('Варна');
  });
});

describe('placed items', () => {
  test.each([0, 90, 180, 270])('land where they were put on a cropped page rotated by %i°', async (angle) => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    page.setCropBox(40, 30, 500, 700);
    page.setRotation(degrees(angle));
    const items: Item[] = [
      { id: '1', page: 0, kind: 'text', x: 100, y: 150, size: 14, text: 'Първи ред\nВтори ред' },
      { id: '2', page: 0, kind: 'mark', mark: 'check', x: 10, y: 10, size: 14 },
      { id: '3', page: 0, kind: 'image', src: PIXEL, x: 200, y: 200, width: 120, height: 40 },
    ];
    const result = await run(await doc.save(), {}, items);

    const [first, second] = await textOn(result.bytes);
    expect(first!.text).toBe('Първи ред');
    expect(first!.x).toBeCloseTo(100, 1);
    expect(first!.y).toBeCloseTo(150 + BASELINE * 14, 1);
    expect(second!.text).toBe('Втори ред');
    expect(second!.y).toBeCloseTo(150 + (BASELINE + LINE_HEIGHT) * 14, 1);
  });

  test('go on the page they belong to', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.addPage();
    const result = await run(await doc.save(), {}, [{ id: '1', page: 1, kind: 'text', x: 9, y: 9, size: 12, text: 'Тук' }]);
    expect(await textOn(result.bytes, 1)).toEqual([]);
    expect((await textOn(result.bytes, 2))[0]!.text).toBe('Тук');
  });
});

test.each([
  ['', 'an owner password only'],
  ['тайна', 'an opening password'],
])('encrypted files can be filled (user password "%s": %s)', async (password) => {
  const doc = await PDFDocument.create();
  doc.getForm().createTextField('name').addToPage(doc.addPage(), { x: 50, y: 700, width: 200, height: 20 });
  doc.encrypt({ ownerPassword: 'owner', userPassword: password });
  const item: Item = { id: '1', page: 0, kind: 'text', x: 9, y: 9, size: 12, text: 'Тук' };
  const result = await run(await doc.save(), { name: 'Иван' }, [item], password);
  expect(result.values.name).toBe('Иван');
  expect((await textOn(result.bytes))[0]!.text).toBe('Тук');
});

test('characters the font cannot draw are reported, not lost', async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  const item: Item = { id: '1', page: 0, kind: 'text', x: 9, y: 9, size: 12, text: 'Да 😀' };
  await expect(run(await doc.save(), {}, [item])).rejects.toMatchObject({ characters: ['😀'] });
  await expect(run(await doc.save(), {}, [item])).rejects.toBeInstanceOf(UnsupportedCharactersError);
});

test('the shared text metrics are the ones in the font', () => {
  const parsed = (fontkit as unknown as { create(data: Uint8Array): Record<string, number> }).create(font);
  expect(parsed.ascent! / parsed.unitsPerEm!).toBeCloseTo(ASCENT, 2);
  expect(-parsed.descent! / parsed.unitsPerEm!).toBeCloseTo(DESCENT, 2);
});
