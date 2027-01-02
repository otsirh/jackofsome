import {
  AnnotationFlags, decodePDFRawStream, degrees, PDFArray, PDFBool, PDFDict, PDFDocument, PDFHexString, PDFInvalidObject, PDFName, PDFNull,
  PDFNumber, PDFRef, PDFString, type PDFObject, type PDFPage, type PDFPageLeaf, type PDFRawStream, type PDFTextField, type PDFWidgetAnnotation,
} from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { deflateSync } from 'node:zlib';
import { getDocument, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import '../../../packages/pdf/test/ownWorker.ts';
import { beforeAll, describe, expect, test } from 'vitest';
import { attachedInEveryWay, EVERY_WAY, listedIn } from '../../../packages/pdf/test/attached.ts';
import { exportPdf, UnsupportedCharactersError, type ExportInput } from '../src/engine/export.ts';
import { isOn, readPage } from '../src/engine/read.ts';
import { startsRight, type FontId } from '../src/engine/scripts.ts';
import { ASCENT, BASELINE, DESCENT, LINE_HEIGHT } from '../src/engine/text.ts';
import type { ButtonWidget, FieldValues, Item, PageInfo, Widget } from '../src/engine/types.ts';
import { TextWriter } from '../src/engine/writer.ts';
import { fontBytes } from './font-files.ts';

const require = createRequire(import.meta.url);
const standardFontDataUrl = `${dirname(require.resolve('pdfjs-dist/package.json'))}/standard_fonts/`;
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

async function run(bytes: Uint8Array, changes: FieldValues, items: Item[] = [], password: string | null = '', lang = 'en') {
  const { pages, widgets } = await read(bytes, password ?? '');
  const loaded: FontId[] = [];
  const loadFont = async (id: FontId) => {
    loaded.push(id);
    return fontBytes(id);
  };
  const input: ExportInput = { bytes, password, pages, widgets, changes, items, loadFont, lang };
  const result = await exportPdf(input);
  return { bytes: result, loaded, ...(await read(result)) };
}

/** Text on a page with the position of its baseline and its size in view space. */
async function textOn(bytes: Uint8Array, pageNumber = 1) {
  const { doc } = await read(bytes);
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  return items.flatMap((item) => {
    if (!('str' in item) || item.str.trim() === '') return [];
    const [, , leaning, upright, x, y] = Util.transform(viewport.transform, item.transform) as [number, number, number, number, number, number];
    return [{ text: item.str, x, y, size: Math.hypot(leaning, upright) }];
  });
}

/** What a page looks like, with a pixel for each point. */
async function drawn(bytes: Uint8Array, pageNumber = 1): Promise<ImageData> {
  const { doc } = await read(bytes);
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const { canvas, context } = (doc.canvasFactory as CanvasMaker).create(viewport.width, viewport.height);
  await page.render({ canvas, viewport }).promise;
  return context.getImageData(0, 0, canvas.width, canvas.height);
}
interface CanvasMaker {
  create(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };
}

/** What a reader draws for the form fields: flatten them into the page and read the text. */
async function drawnFieldText(bytes: Uint8Array, pageNumber = 1): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  doc.getForm().flatten({ updateFieldAppearances: false });
  return (await textOn(await doc.save(), pageNumber)).map((item) => item.text).join(' ');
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

  test('checkboxes that stand for the same value are ticked together', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const box = doc.getForm().createCheckBox('answer');
    for (const [index, widget] of [50, 90, 130].entries()) {
      box.addToPage(page, { x: widget, y: 700, width: 12, height: 12 });
      // Each widget has a state of its own; the field's list says what the states stand for.
      const states = (box.acroField.getWidgets()[index]!.dict.lookup(PDFName.of('AP')) as PDFDict).lookup(PDFName.of('N')) as PDFDict;
      states.set(PDFName.of(String(index)), states.get(PDFName.of('Yes'))!);
      states.delete(PDFName.of('Yes'));
    }
    box.acroField.dict.set(PDFName.of('Opt'), doc.context.obj(['да', 'не', 'да'].map((value) => PDFHexString.fromText(value))));
    const bytes = await doc.save({ updateFieldAppearances: false });
    const shown = (await read(bytes)).widgets;
    expect(shown.map((widget) => 'onValue' in widget && widget.onValue)).toEqual(['да', 'не', 'да']);

    const result = await run(bytes, { answer: shown[2]!.id });
    expect(await appearanceStates(result.bytes, 'answer')).toEqual(['0', 'Off', '2']);
    expect(await appearanceStates((await run(result.bytes, { answer: shown[1]!.id })).bytes, 'answer')).toEqual(['Off', '1', 'Off']);
  });

  describe('radio buttons of the same value', () => {
    const drawings = (widget: PDFWidgetAnnotation) => widget.dict.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N'), PDFDict);
    /** A field with a button for each name, which is what its state is called when it is on. The values can be told apart from the names. */
    async function buttons(names: string[], inUnison: boolean, values?: string[]): Promise<Uint8Array> {
      const doc = await PDFDocument.create();
      const page = doc.addPage();
      const group = doc.getForm().createRadioGroup('sex');
      if (inUnison) group.disableMutualExclusion();
      for (const [index, name] of names.entries()) {
        group.addOptionToPage(`${index}`, page, { x: 50 + 40 * index, y: 700, width: 12, height: 12 });
        const states = drawings(group.acroField.getWidgets()[index]!);
        const own = states.keys().find((state) => state !== PDFName.of('Off'))!;
        const drawing = states.get(own)!;
        states.delete(own);
        states.set(PDFName.of(name), drawing);
      }
      if (values) group.acroField.dict.set(PDFName.of('Opt'), doc.context.obj(values.map((value) => PDFHexString.fromText(value))));
      else group.acroField.dict.delete(PDFName.of('Opt'));
      return doc.save({ updateFieldAppearances: false });
    }

    test.each<[string, Parameters<typeof buttons>, on: boolean[][]]>([
      ['go together where the form says so', [['a', 'b', 'a'], true], [[true, false, true], [false, true, false], [true, false, true]]],
      ['go together also if only their values are the same', [['0', '1', '2'], true, ['a', 'b', 'a']], [[true, false, true], [false, true, false], [true, false, true]]],
      ['exclude each other where it does not', [['a', 'b', 'a'], false], [[true, false, false], [false, true, false], [false, false, true]]],
      ['exclude each other also if only their values are the same', [['0', '1', '2'], false, ['a', 'b', 'a']], [[true, false, false], [false, true, false], [false, false, true]]],
    ])('%s, on the screen as in the file', async (_, given, on) => {
      const bytes = await buttons(...given);
      const { widgets } = await read(bytes);
      const shown = widgets as ButtonWidget[];
      for (const [index, pressed] of shown.entries()) {
        expect(shown.map((widget) => isOn(widget, pressed))).toEqual(on[index]);
        const result = await run(bytes, { sex: pressed.id });
        expect((await appearanceStates(result.bytes, 'sex')).map((state) => state !== 'Off')).toEqual(on[index]);
        expect(await appearanceStates((await run(result.bytes, { sex: '' })).bytes, 'sex')).toEqual(['Off', 'Off', 'Off']);
      }
      expect(shown.map((widget) => isOn(widget, undefined))).toEqual([false, false, false]);
    });

    test('that go together are still on together when the file is opened again', async () => {
      const bytes = await buttons(['a', 'b', 'a'], true);
      const { values, widgets } = await run(bytes, { sex: (await read(bytes)).widgets[2]!.id });
      const shown = widgets as ButtonWidget[];
      expect(shown.map((widget) => isOn(widget, shown.find(({ id }) => id === values.sex)))).toEqual([true, false, true]);
    });

    test('are not taken for the same if the file gives them no value', async () => {
      const doc = await PDFDocument.load(await buttons(['a', 'b', 'a'], true));
      for (const widget of doc.getForm().getRadioGroup('sex').acroField.getWidgets()) widget.dict.delete(PDFName.of('AP'));
      const bytes = await doc.save({ updateFieldAppearances: false });
      const shown = (await read(bytes)).widgets as ButtonWidget[];
      expect(shown.map((widget) => isOn(widget, shown[2]))).toEqual([false, false, true]);
      const states = await appearanceStates((await run(bytes, { sex: shown[2]!.id })).bytes, 'sex');
      expect(states.map((state) => state !== 'Off')).toEqual([false, false, true]);
    });
  });

  test('a box can be cleared although the field has another one that is not shown', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const box = doc.getForm().createCheckBox('agree');
    for (const x of [50, 90]) box.addToPage(page, { x, y: 700, width: 12, height: 12 });
    box.acroField.getWidgets()[1]!.setFlagTo(AnnotationFlags.Hidden, true);
    const bytes = await doc.save({ updateFieldAppearances: false });
    const [shown] = (await read(bytes)).widgets;

    const ticked = await run(bytes, { agree: shown!.id });
    expect(await appearanceStates(ticked.bytes, 'agree')).toEqual(['Yes', 'Yes']);
    const cleared = await run(ticked.bytes, { agree: '' });
    expect(cleared.values.agree).toBe('');
    expect(await appearanceStates(cleared.bytes, 'agree')).toEqual(['Off', 'Off']);
  });

  test('a box with nothing to show when it is on gets a mark, and keeps its value', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const box = doc.getForm().createCheckBox('agree');
    box.addToPage(page, { x: 50, y: 700, width: 12, height: 12 });
    const group = doc.getForm().createRadioGroup('sex');
    group.addOptionToPage('мъж', page, { x: 50, y: 650, width: 12, height: 12 });
    group.addOptionToPage('жена', page, { x: 90, y: 650, width: 12, height: 12 });
    for (const widget of [...box.acroField.getWidgets(), ...group.acroField.getWidgets()]) {
      widget.dict.delete(PDFName.of('AP'));
      widget.dict.delete(PDFName.of('AS'));
    }
    const bytes = await doc.save({ updateFieldAppearances: false });
    const [agree, man, woman] = (await read(bytes)).widgets.map((widget) => widget.id);

    const first = await run(bytes, { agree: agree!, sex: woman! });
    expect(first.values).toEqual({ agree, sex: woman });
    const second = await run(first.bytes, { agree: '', sex: man! });
    expect(second.values).toEqual({ agree: '', sex: man });
    const states = await appearanceStates(second.bytes, 'sex');
    expect(states[0]).not.toBe('Off');
    expect(states[1]).toBe('Off');
  });

  describe('a dropdown', () => {
    const LONG = 'Община с дълго име в далечна област';
    /** Its options have values of their own, apart from what is shown for them. The size of the letters is left open, and readers are told to draw it themselves. */
    const cities = async (chosen: string) => {
      const doc = await PDFDocument.create();
      const page = doc.addPage();
      const form = doc.getForm();
      form.createTextField('other').addToPage(page, { x: 50, y: 600, width: 150, height: 20 });
      const dropdown = form.createDropdown('city');
      dropdown.addToPage(page, { x: 50, y: 700, width: 150, height: 20 });
      const options = Object.entries({ SOF: 'София', VAR: 'Варна', LONG }).map((option) => option.map((text) => PDFHexString.fromText(text)));
      const { dict } = dropdown.acroField;
      dict.set(PDFName.of('Opt'), doc.context.obj(options));
      dict.set(PDFName.of('V'), PDFHexString.fromText(chosen));
      dict.set(PDFName.of('DA'), PDFString.of('/Helv 0 Tf 0 g'));
      dropdown.acroField.getWidgets()[0]!.dict.delete(PDFName.of('DA'));
      form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True);
      return doc.save({ updateFieldAppearances: false });
    };

    test('stores the option value and draws its label', async () => {
      const result = await run(await cities('SOF'), { city: ['VAR'] });
      expect(result.values.city).toEqual(['VAR']);
      expect(await drawnFieldText(result.bytes)).toBe('Варна');
    });

    test('is drawn with the label also if nobody touched it', async () => {
      const result = await run(await cities('SOF'), { other: 'Нещо' });
      expect(result.values.city).toEqual(['SOF']);
      expect(await drawnFieldText(result.bytes)).toBe('Нещо София');
    });

    test('makes a long label fit, as a line of text does', async () => {
      const doc = await PDFDocument.load((await run(await cities('SOF'), { city: ['LONG'] })).bytes);
      doc.getForm().flatten({ updateFieldAppearances: false });
      const page = await (await read(await doc.save())).doc.getPage(1);
      const [line] = (await page.getTextContent()).items as { str: string; width: number }[];
      expect(line?.str).toBe(LONG);
      expect(line?.width).toBeGreaterThan(135);
      expect(line?.width).toBeLessThan(150);
    });
  });
});

describe('forms that are not built by the book', () => {
  /** A page with a text field called "name", for a test to break. */
  const broken = async (breakIt: (doc: PDFDocument, field: PDFTextField, page: PDFPage) => void) => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const field = doc.getForm().createTextField('name');
    field.addToPage(page, { x: 50, y: 700, width: 200, height: 20 });
    breakIt(doc, field, page);
    return doc.save({ updateFieldAppearances: false });
  };
  const listedFields = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getForm().getFields().map((field) => field.getName());
  /** The drawing instructions of the field's widget. */
  const appearance = async (bytes: Uint8Array) => {
    const [widget] = (await PDFDocument.load(bytes)).getForm().getTextField('name').acroField.getWidgets();
    return new TextDecoder('latin1').decode(decodePDFRawStream(widget!.getAppearances()!.normal as PDFRawStream).decode());
  };

  test.each<[string, Parameters<typeof broken>[0]]>([
    ['the form does not list', (doc, field) => {
      const { Fields } = doc.getForm().acroForm.normalizedEntries();
      Fields.remove(Fields.indexOf(field.ref)!);
    }],
    ['of a file with no form at all', (doc) => doc.catalog.delete(PDFName.of('AcroForm'))],
  ])('a field %s is filled, and joins the form', async (_, breakIt) => {
    const bytes = await broken(breakIt);
    expect((await read(bytes)).widgets.map((widget) => widget.field)).toEqual(['name']);

    const result = await run(bytes, { name: 'Иван' });
    expect(result.values.name).toBe('Иван');
    expect(await listedFields(result.bytes)).toEqual(['name']);
    expect(await drawnFieldText(result.bytes)).toContain('Иван');
  });

  test('a field under a parent with no name is found', async () => {
    const bytes = await broken((doc, field) => {
      const parent = doc.context.register(doc.context.obj({ Kids: [field.ref] }));
      field.acroField.dict.set(PDFName.of('Parent'), parent);
      const { Fields } = doc.getForm().acroForm.normalizedEntries();
      Fields.set(Fields.indexOf(field.ref)!, parent);
    });
    expect((await run(bytes, { name: 'Иван' })).values.name).toBe('Иван');
  });

  test.each<[string, Parameters<typeof broken>[0]]>([
    ['an entry of the form that leads nowhere', (doc) => doc.getForm().acroForm.addField(PDFRef.of(9999))],
    ['a container that holds nothing', (doc) => doc.getForm().acroForm.addField(doc.context.register(doc.context.obj({ T: PDFString.of('group'), Kids: [] })))],
    ['a parent that is not there', (_, field) => field.acroField.dict.set(PDFName.of('Parent'), PDFRef.of(9999))],
    ['a kid that is not there', (_, field) => field.acroField.Kids()!.push(PDFRef.of(9999))],
  ])('%s does not stop the form from being filled', async (_, breakIt) => {
    expect((await run(await broken(breakIt), { name: 'Иван' })).values.name).toBe('Иван');
  });

  test('a widget its field does not list is drawn too', async () => {
    const bytes = await broken((_, field, page) => {
      field.addToPage(page, { x: 50, y: 600, width: 200, height: 20 });
      field.acroField.Kids()!.remove(1);
    });
    const result = await run(bytes, { name: 'Иван' });
    expect((await drawnFieldText(result.bytes)).match(/Иван/g)).toHaveLength(2);
  });

  test('what was typed into a field the file does not have is reported, not dropped', async () => {
    const bytes = await broken(() => {});
    const { pages, widgets } = await read(bytes);
    const ghost: Widget = { ...widgets[0]!, id: 'annot_p0_1', field: 'ghost' };
    const input: ExportInput = {
      bytes, password: '', pages, widgets: [ghost], changes: { ghost: 'Иван' }, items: [], loadFont: async (id) => fontBytes(id), lang: 'en',
    };
    await expect(exportPdf(input)).rejects.toThrow('ghost');
  });

  test('a tab fits a field that counts its characters', async () => {
    const bytes = await broken((_, field) => field.setMaxLength(5));
    expect((await run(bytes, { name: 'ab\tcd' })).values.name).toBe('ab cd');
  });

  test('a value that was already longer than the field allows can be edited', async () => {
    const bytes = await broken((_, field) => {
      field.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('ABCDEFGH'));
      field.acroField.dict.set(PDFName.of('MaxLen'), PDFNumber.of(5));
    });
    expect((await run(bytes, { name: 'ABCDEFG' })).values.name).toBe('ABCDEFG');
  });

  test('a comb shows as many characters as it has cells, and keeps them all', async () => {
    const bytes = await broken((_, field) => {
      field.setMaxLength(4);
      field.enableCombing();
      field.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('ABCDEF'));
    });
    const result = await run(bytes, { name: 'ABCDEX' });
    expect(result.values.name).toBe('ABCDEX');
    expect((await drawnFieldText(result.bytes)).replaceAll(' ', '')).toBe('ABCD');
  });

  test('the colour, and the limit that makes a comb, can come from above the field', async () => {
    const bytes = await broken((doc, field) => {
      const { dict } = field.acroField;
      dict.delete(PDFName.of('DA'));
      dict.set(PDFName.of('Ff'), PDFNumber.of(1 << 24));
      const form = doc.getForm().acroForm;
      form.dict.set(PDFName.of('DA'), PDFString.of('/Helv 9 Tf 0 0 1 rg'));
      const parent = doc.context.register(doc.context.obj({ T: PDFString.of('group'), Kids: [field.ref], MaxLen: 8 }));
      dict.set(PDFName.of('Parent'), parent);
      const { Fields } = form.normalizedEntries();
      Fields.set(Fields.indexOf(field.ref)!, parent);
    });
    const result = await run(bytes, { 'group.name': 'Иван' });
    expect(result.values['group.name']).toBe('Иван');
    const flat = await PDFDocument.load(result.bytes);
    const drawn = flat.getForm().getTextField('group.name');
    expect(drawn.acroField.getDefaultAppearance()).toMatch(/^0 0 1 rg/);
    expect(drawn.isCombed()).toBe(true);
    // One cell for each letter: four pieces of text, not one word.
    flat.getForm().flatten({ updateFieldAppearances: false });
    expect((await textOn(await flat.save())).map((item) => item.text)).toEqual(['И', 'в', 'а', 'н']);
  });

  test('the colour of the text is kept', async () => {
    const bytes = await broken((doc, field) => {
      field.acroField.dict.delete(PDFName.of('DA'));
      doc.getForm().acroForm.dict.set(PDFName.of('DA'), PDFString.of('/Helv 9 Tf 0 0 1 rg'));
    });
    expect(await appearance((await run(bytes, { name: 'Иван' })).bytes)).toContain('0 0 1 rg');
  });

  // If most of the numbers in a file are of nothing, the objects get other ones in the new file.
  test('a field that has another number in the new file is not taken for the one that has its old number there', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    for (let free = 0; free < 3; free++) doc.context.nextRef();
    const form = doc.getForm();
    for (const name of ['name', 'agree', 'city', 'paid', 'street']) {
      const field = ['agree', 'paid'].includes(name) ? form.createCheckBox(name) : form.createTextField(name);
      field.addToPage(page, { x: 50, y: 700 - 30 * form.getFields().length, width: 200, height: 20 });
    }
    doc.catalog.set(PDFName.of('Missing'), PDFRef.of(8_388_606));
    const bytes = await doc.save({ updateFieldAppearances: false });
    const idsIn = async (file: Uint8Array) => (await read(file)).widgets.map(({ id }) => id);
    const before = await idsIn(bytes);

    const result = await run(bytes, { name: 'Иван', agree: before[1]!, city: 'Русе', paid: before[3]!, street: 'Дунавска' });
    const after = await idsIn(result.bytes);
    expect(after.filter((id, index) => before.includes(id) && before[index] !== id), 'Some have to have the number that another one had').not.toEqual([]);
    expect(result.values).toEqual({ name: 'Иван', agree: after[1], city: 'Русе', paid: after[3], street: 'Дунавска' });
  });

  // Preview and Safari do not show the drawing of a text. They draw it anew by this style, and in black if the color has a line to itself.
  test('the style of what was entered is on one line, and the one of an untouched field stays', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const form = doc.getForm();
    const lines = form.createTextField('lines');
    lines.enableMultiline();
    const [menu, list] = [form.createDropdown('menu'), form.createOptionList('list')];
    for (const field of [menu, list]) field.setOptions(['one', 'two']);
    const style = PDFName.of('DA');
    for (const [index, field] of [form.createTextField('line'), lines, menu, list, form.createTextField('untouched')].entries()) {
      field.addToPage(page, { x: 50, y: 700 - 60 * index, width: 200, height: 40 });
      for (const { dict } of field.acroField.getWidgets()) dict.delete(style);
      field.acroField.dict.set(style, PDFString.of('/Helv 12 Tf 0 0 1 rg'));
    }
    form.getTextField('untouched').acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('Старо'));
    form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True);
    const result = await run(await doc.save({ updateFieldAppearances: false }), { line: 'Иван', lines: 'Иван\nПетров', menu: ['two'], list: ['two'] });

    const saved = (await PDFDocument.load(result.bytes)).getForm().getFields().map((field) => {
      const objects = [field.acroField, ...field.acroField.getWidgets()].filter(({ dict }) => dict.has(style));
      return [field.getName(), ...objects.map(({ dict }) => dict.lookup(style, PDFString).decodeText().replace(/\/Arimo\S*/, '/Arimo'))];
    });
    const written = '0 0 1 rg /Arimo 12 Tf';
    expect(saved).toEqual([
      ...['lines', 'menu', 'list', 'line'].map((name) => [name, written, written]),
      ['untouched', '/Helv 12 Tf 0 0 1 rg'],
    ]);
  });
});

describe('placed items', () => {
  // Only multiples of 90 are allowed. pdf.js does not turn a page that says anything else.
  test.each([0, 90, 180, 270, -90, 450, 45, 89.9])('land where they were put on a cropped page rotated by %s°', async (angle) => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    page.setCropBox(40, 30, 500, 700);
    page.node.set(PDFName.of('Rotate'), PDFNumber.of(angle));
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

  test('do not go on another page that has the same list of parts for its content', async () => {
    const doc = await PDFDocument.create();
    const { context } = doc;
    const parts = context.register(context.obj([context.register(context.stream('0 0 9 9 re f'))]));
    for (const page of [doc.addPage(), doc.addPage()]) page.node.set(PDFName.of('Contents'), parts);
    const result = await run(await doc.save(), {}, [{ id: '1', page: 0, kind: 'text', x: 9, y: 9, size: 12, text: 'Тук' }]);
    expect((await textOn(result.bytes, 1))[0]!.text).toBe('Тук');
    expect(await textOn(result.bytes, 2)).toEqual([]);
  });

  // From a program that writes all that is empty in the same way.
  test('go on a page that has empty lists in place of its fonts, pictures and styles', async () => {
    const doc = await PDFDocument.create();
    const shared = doc.context.register(doc.context.obj({ Font: [], XObject: [], ExtGState: [] }));
    for (const page of [doc.addPage(), doc.addPage()]) page.node.set(PDFName.of('Resources'), shared);
    const result = await run(await doc.save(), {}, [
      { id: '1', page: 0, kind: 'text', x: 9, y: 9, size: 12, text: 'Тук' },
      { id: '2', page: 0, kind: 'image', src: PIXEL, x: 200, y: 200, width: 120, height: 40 },
    ]);
    expect((await textOn(result.bytes, 1))[0]!.text).toBe('Тук');
    // The other page shares them and gets nothing, so it stays as it was.
    const [, other] = (await PDFDocument.load(result.bytes)).getPages();
    expect(String(other!.node.Resources())).toBe(String(doc.context.lookup(shared)));
  });
});

describe('items on a page whose own drawing is not closed, or closed too often', () => {
  const n = PDFName.of;
  /** Drawing commands as they are, or packed. */
  type Part = string | { bytes: Uint8Array; filter: string };

  /** A small page with this content. */
  async function file(parts: Part[], change: (page: PDFPage, parts: PDFRef[]) => void = () => {}): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const { context } = doc;
    const page = doc.addPage([300, 200]);
    const hidden = context.register(context.obj({ Type: 'OCG', Name: PDFString.of('Hidden') }));
    doc.catalog.set(n('OCProperties'), context.obj({ OCGs: [hidden], D: { OFF: [hidden] } }));
    page.node.set(n('Resources'), context.obj({
      Font: { F1: { Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' } },
      ExtGState: { Faint: { ca: 0.1, CA: 0.1, BM: 'Multiply' } },
      Properties: { Hidden: hidden },
    }));
    const streams = parts.map((part) => context.register(typeof part === 'string' ? context.stream(part) : context.stream(part.bytes, { Filter: part.filter })));
    page.node.set(n('Contents'), streams.length === 1 ? streams[0]! : context.obj(streams));
    change(page, streams);
    return doc.save();
  }
  const packed = (content: string): Part => ({ bytes: deflateSync(Buffer.from(content, 'latin1')), filter: 'FlateDecode' });

  // The mark is drawn as a path, so it would take along one that the page has left.
  const items: Item[] = [
    { id: '1', page: 0, kind: 'mark', mark: 'check', x: 70, y: 118, size: 16 },
    { id: '2', page: 0, kind: 'text', x: 100, y: 120, size: 12, text: 'Here' },
    { id: '3', page: 0, kind: 'image', src: PIXEL, x: 135, y: 118, width: 30, height: 16 },
  ];
  const isOnItems = (x: number, y: number) => x >= 65 && x < 170 && y >= 113 && y < 139;
  const sign = async (bytes: Uint8Array) => (await run(bytes, {}, items, null)).bytes;
  /** The text on the page, with its place and its size to a tenth of a point. */
  const texts = async (bytes: Uint8Array) =>
    (await textOn(bytes)).map(({ text, x, y, size }) => [text, ...[x, y, size].map((value) => Math.round(value * 10) / 10)]);
  const HERE = ['Here', 100, Math.round((120 + BASELINE * 12) * 10) / 10, 12];

  /** How much two drawings of the page differ, where the items are or everywhere else. */
  const differing = (one: ImageData, other: ImageData, onItems: boolean) => one.data.filter((value, at) =>
    value !== other.data[at] && isOnItems((at >> 2) % one.width, Math.floor((at >> 2) / one.width)) === onItems).length;
  let onEmptyPage: ImageData;
  beforeAll(async () => {
    onEmptyPage = await drawn(await sign(await file([])));
  });

  const HALF = '0.5 0 0 0.5 0 0 cm';
  const TEXT = 'BT /F1 40 Tf 40 300 Td (page) Tj ET';
  const PICTURE = '20 0 0 20 400 40 cm BI /W 9 /H 1 /BPC 8 /CS /G ID';

  test.each<[string, Part[], Parameters<typeof file>[1]?]>([
    ['nothing left open', [`q ${HALF} ${TEXT} Q`]],
    ['q without Q', [`${HALF} q ${TEXT}`]],
    ['three q and one Q', [`${HALF} q q q ${TEXT} Q`]],
    ['Q without q, then a transformation', [`Q ${HALF} ${TEXT}`]],
    ['Q without q, but not at the start', [`q ${HALF} ${TEXT} Q Q ${HALF}`]],
    ['a transformation, then Q without q', [`${HALF} Q ${TEXT}`]],
    ['Q without q, then q without Q', [`${HALF} Q q ${TEXT}`]],
    ['BT without ET', [`${HALF} q BT /F1 40 Tf 40 300 Td (page) Tj`]],
    ['BT without ET, with its text as a clip', [`${HALF} q BT /F1 40 Tf 7 Tr 40 300 Td (page) Tj`]],
    ['marked content without its end', [`/Span BMC ${HALF} q ${TEXT}`]],
    ['a hidden layer without its end', [`q ${HALF} ${TEXT} Q /OC /Hidden BDC BT /F1 9 Tf 20 20 Td (hidden) Tj ET`]],
    ['a clip', [`0 0 90 200 re W n q q ${HALF} ${TEXT} Q`]],
    ['colour, transparency and a blend mode', [`1 g 1 G /Faint gs q q ${HALF} ${TEXT} Q`]],
    ['the way text is set', [`3 Tr 9 Tc 9 Tw 200 Tz 9 Ts q q ${HALF} ${TEXT} Q`]],
    ['a path that is not painted', [`q ${HALF} ${TEXT} Q 5 w 20 20 m 250 20 l`]],
    ['a clip that is not finished', [`${HALF} q ${TEXT} 0 0 90 90 re W`]],
    ['Q in a text, a name, a list and a comment', [`${HALF} q q q q q /Q MP /Span << /Q [ (Q) <51> ] >> BDC EMC % Q\n${TEXT} BT /F1 9 Tf 40 40 Td (Q \\) Q ( Q ) Q) Tj ET`]],
    ['Q in the data of a small picture', [`${HALF} q q ${PICTURE} Q Q q ( Q\nEI Q ${TEXT}`]],
    ['EI and Q in the data of a small picture', [`${HALF} q q ${PICTURE} \xffEI \xff Q Q\nEI Q ${TEXT}`]],
    ['a small picture without its end', [`${HALF} q ${TEXT} q ${PICTURE} abcde`]],
    ['a text without its end', [`${HALF} q ${TEXT} BT (Q Q`]],
    ['a text in hex digits without its end', [`${HALF} q ${TEXT} BT <5151`]],
    ['a list without its end', [`${HALF} q ${TEXT} BT [ (Q) 5`]],
    ['a dictionary without its end', [`${HALF} q ${TEXT} /Span << /MCID 0`]],
    ['a comment at the very end', [`${HALF} q ${TEXT} % Q`]],
    ['numbers at the very end', [`${HALF} q ${TEXT} 0.5 0 0 0.5 0 0`]],
    ['a text right before its end', [`${HALF} q BT /F1 40 Tf 40 300 Td (page) TjET`]],
    ['Q right behind another command', [`${HALF} q ${TEXT} 1 0 0 rg 40 40 60 60 re fQ`]],
    ['q right behind another command', [`${HALF} 1 0 0 rg 40 40 60 60 re fq 3 0 0 3 0 0 cm Q ${TEXT}`]],
    ['commands right behind numbers, and numbers behind them', [`0.5 0 0 0.5 0 0cm q ${TEXT} 1 0 0RG9 w40 40 m140 40 lS`]],
    ['several parts', [HALF, 'q BT /F1 40 Tf 40', '300 Td (page) Tj', 'ET']],
    ['several parts, each the end of a word', [`${HALF} q`, 'q', 'Q', TEXT]],
    ['several parts with Q without q', ['q', 'Q', 'Q', HALF, TEXT]],
    ['packed content', [packed(`${HALF} q ${TEXT}`)]],
    ['a part that is damaged from the start', [`${HALF} q`, { bytes: Buffer.from('damaged'), filter: 'FlateDecode' }, TEXT]],
    ['a part that is damaged further on', [{ bytes: deflateSync(Buffer.from(`${HALF} q ${TEXT} q 1 0 0 RG 40 40 m 90 90 l S`)).subarray(0, -16), filter: 'FlateDecode' }, TEXT]],
    ['a part packed in a way nobody knows', [{ bytes: Buffer.from('?'), filter: 'Whatever' }]],
    ['parts that are not there', [`${HALF} q`, TEXT], (page, [first, second]) => page.node.set(n('Contents'), page.doc.context.obj([first!, PDFRef.of(999), null, second!]))],
    ['a list of parts that is kept apart', [`${HALF} q`, TEXT], ({ node, doc }) => node.set(n('Contents'), doc.context.register(node.Contents()!))],
    ['a list of fonts that is none', [`q ${HALF} ${TEXT} Q`], ({ node }) => node.Resources()!.set(n('Font'), node.context.obj([]))],
    ['a list of pictures that nobody can read', [`q ${HALF} ${TEXT} Q`], ({ node }) => node.Resources()!.set(n('XObject'), node.context.register(PDFInvalidObject.of(Buffer.from(')'))))],
    ['no content', [], ({ node }) => node.delete(n('Contents'))],
    ['no parts', []],
    ['content that is null', [], ({ node }) => node.set(n('Contents'), PDFNull)],
    ['content that is not there', [], ({ node }) => node.set(n('Contents'), PDFRef.of(999))],
    ['empty content', ['']],
  ])('%s', async (_, parts, change) => {
    const bytes = await file(parts, change);
    const signed = await sign(bytes);
    expect(await texts(signed)).toEqual([...await texts(bytes), HERE]);

    // The items look as they do on an empty page, and all around them the page looks as it did.
    const look = await drawn(signed);
    expect(differing(look, onEmptyPage, true)).toBe(0);
    expect(differing(look, await drawn(bytes), false)).toBe(0);

    const turned = await file(parts, (page, streams) => {
      change?.(page, streams);
      page.setCropBox(20, 10, 260, 180);
      page.setRotation(degrees(90));
    });
    expect(await texts(await sign(turned))).toEqual([...await texts(turned), HERE]);
  });
});

describe('items on a page that the file lists more than once', () => {
  const n = PDFName.of;
  const PARENT = n('Parent');
  type Branch = (string | Branch)[];
  type Change = (doc: PDFDocument, listed: (one: string | Branch) => PDFDict, refs: Map<string | Branch, PDFRef>) => void;
  const pagesIn = (one: string | Branch): number => (typeof one === 'string' ? 1 : one.reduce<number>((sum, kid) => sum + pagesIn(kid), 0));

  /** A file with this page tree. The same letter is the same page wherever it stands, and the same list the same branch. */
  async function listing(tree: Branch, change: Change = () => {}): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const { context } = doc;
    const font = context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' }));
    const refs = new Map<string | Branch, PDFRef>();
    const add = (one: string | Branch, Parent?: PDFRef): PDFRef => {
      const known = refs.get(one);
      if (known) return known;
      const ref = context.nextRef();
      refs.set(one, ref);
      if (typeof one === 'string') {
        const Contents = context.register(context.stream(`BT /F1 18 Tf 40 300 Td (Page ${one}) Tj ET`));
        context.assign(ref, context.obj({ Type: 'Page', Parent, MediaBox: [0, 0, 300, 400], Resources: { Font: { F1: font } }, Contents }));
      } else {
        context.assign(ref, context.obj({ Type: 'Pages', Parent, Kids: one.map((kid) => add(kid, ref)), Count: pagesIn(one) }));
      }
      return ref;
    };
    doc.catalog.set(n('Pages'), add(tree));
    change(doc, (one) => context.lookup(refs.get(one), PDFDict), refs);
    return doc.save({ addDefaultPage: false, updateFieldAppearances: false });
  }
  const write = (page: number, text: string): Item => ({ id: `${page}`, page, kind: 'text', x: 60, y: 50, size: 12, text });
  const texts = async (bytes: Uint8Array) => {
    const { doc } = await read(bytes);
    return Promise.all(Array.from({ length: doc.numPages }, async (_, index) => (await textOn(bytes, index + 1)).map((item) => item.text)));
  };
  /** What a page looks like, short enough to be compared. */
  const look = async (bytes: Uint8Array, place: number) => {
    const { width, height, data } = await drawn(bytes, place + 1);
    return `${width} x ${height}, ${createHash('sha256').update(data).digest('hex')}`;
  };

  /** Every place in the tree, with the page that is there. The numbers of pages have to be right, and the branches in order. */
  async function placesIn(bytes: Uint8Array) {
    const { catalog, context } = await PDFDocument.load(bytes);
    const places: { page: PDFRef; branch: PDFRef; parent: PDFObject | undefined }[] = [];
    const visit = (branch: PDFRef) => {
      const { length } = places;
      const list = context.lookup(branch, PDFDict);
      for (const ref of list.lookup(n('Kids'), PDFArray).asArray() as PDFRef[]) {
        const kid = context.lookup(ref, PDFDict);
        if (!kid.has(n('Kids'))) {
          places.push({ page: ref, branch, parent: kid.get(PARENT) });
          continue;
        }
        expect(kid.get(PARENT)).toBe(branch);
        visit(ref);
      }
      expect(list.lookup(n('Count'), PDFNumber).asNumber()).toBe(places.length - length);
    };
    visit(catalog.get(n('Pages')) as PDFRef);
    return places;
  }

  const branch: Branch = ['b', 'a'];
  describe.each<[string, Branch, [number, number]]>([
    ['next to itself', ['a', 'a', 'b'], [0, 1]],
    ['far apart', ['a', 'b', 'c', 'd', 'a'], [0, 4]],
    ['in two branches', [['b', 'a'], ['c', ['a', 'd']]], [1, 3]],
    ['in a branch that is listed twice', [branch, 'c', branch], [1, 4]],
  ])('%s', (_, tree, [first, second]) => {
    test.each([
      ['the first place', [write(first, 'Here')]],
      ['the second place', [write(second, 'There')]],
      ['both, each with a text of its own', [write(first, 'Here'), write(second, 'There')]],
    ])('go on %s', async (_, items) => {
      const bytes = await listing(tree);
      const [before, listed] = [await texts(bytes), await placesIn(bytes)];
      expect(listed[first]!.page).toBe(listed[second]!.page);

      const { bytes: signed } = await run(bytes, {}, items, null);
      expect(await texts(signed)).toEqual(before.map((own, page) => [...own, ...items.flatMap((item) => (item.page === page && 'text' in item ? [item.text] : []))]));

      // The second place has got a page of its own, and all the others have the pages that they had.
      const now = await placesIn(signed);
      expect(listed.flatMap(({ page }, place) => (now[place]!.page === page ? [] : [place]))).toEqual([second]);
      for (const place of [first, second]) expect(now[place]!.parent).toBe(now[place]!.branch);
    });
  });

  test.each<[string, Branch, number[]]>([
    ['side by side', ['a', 'a', 'a'], [0, 1, 2]],
    ['by itself, and in a branch that is listed twice', ['a', branch, 'c', branch, 'd'], [0, 2, 5]],
  ])('go on each of three places: %s', async (_, tree, places) => {
    const bytes = await listing(tree);
    const { bytes: signed } = await run(bytes, {}, places.map((page) => write(page, `Text ${page}`)), null);
    expect(await texts(signed)).toEqual((await texts(bytes)).map((own, page) => [...own, ...(places.includes(page) ? [`Text ${page}`] : [])]));
  });

  test('on another page leave it as it is', async () => {
    const bytes = await listing([branch, 'a', 'c', branch, 'd']);
    const { bytes: signed } = await run(bytes, {}, [write(3, 'Here')], null);
    expect(await texts(signed)).toEqual([['Page b'], ['Page a'], ['Page a'], ['Page c', 'Here'], ['Page b'], ['Page a'], ['Page d']]);
    expect(await placesIn(signed)).toEqual(await placesIn(bytes));
  });

  test.each([[0, 1], [1, 0]])('of every kind, on place %i, leave place %i as it was', async (place, untouched) => {
    const items: Item[] = [
      write(place, 'Тук'),
      { id: 'mark', page: place, kind: 'mark', mark: 'check', x: 100, y: 150, size: 40 },
      { id: 'image', page: place, kind: 'image', src: PIXEL, x: 150, y: 200, width: 100, height: 40 },
    ];
    const bytes = await listing(['a', 'a', 'b']);
    const { bytes: signed } = await run(bytes, {}, items, null);
    expect(await look(signed, untouched)).toBe(await look(bytes, untouched));
    // Where they are, they look as they do on a page that is listed once.
    const { bytes: once } = await run(await listing(['a', 'b']), {}, items.map((item) => ({ ...item, page: 0 })), null);
    expect(await look(signed, place)).toBe(await look(once, 0));

    // Its content and its font are in the file once, and what was added is on one page only.
    const pages = (await PDFDocument.load(signed)).getPages().map(({ node }) => node);
    const [page, clean] = [pages[place]!, pages[untouched]!];
    expect((page.Contents() as PDFArray).asArray()).toContain(clean.get(n('Contents')));
    const names = (node: PDFPageLeaf, kind: string) => node.Resources()!.lookupMaybe(n(kind), PDFDict)?.entries() ?? [];
    expect(names(clean, 'Font')).toEqual([names(page, 'Font')[0]]);
    expect(names(page, 'Font')).toHaveLength(2);
    expect([names(clean, 'XObject').length, names(page, 'XObject').length]).toEqual([0, 1]);
  });

  // The branch that a page names as its parent says how large the page is, how it is turned and what its fonts are, also where another one lists it.
  test.each<[string, number, number, number, ((page: PDFDict) => void)?]>([
    ['only its size', 0, 250, 450],
    ['all there is to say', 1, 340, 460],
    ['nothing', 2, 612, 792],
    ['how to turn it, and it has an empty rotation of its own', 1, 460, 340, (page) => page.set(n('Rotate'), PDFNull)],
  ])('leave its size, rotation and fonts as they were, when its parent says %s', async (_, named, width, height, change) => {
    const branches: Branch[] = [['b', 'a'], ['a', 'c'], ['a', 'd']];
    const bytes = await listing(branches, (doc, listed, refs) => {
      listed('a').delete(n('MediaBox'));
      // If nobody says what F1 is, readers take any font they like.
      if (named < 2) listed('a').delete(n('Resources'));
      listed('a').set(PARENT, refs.get(branches[named]!)!);
      change?.(listed('a'));
      ['Courier', 'Times-Roman'].forEach((BaseFont, branch) => {
        listed(branches[branch]!).set(n('Resources'), doc.context.obj({ Font: { F1: { Type: 'Font', Subtype: 'Type1', BaseFont } } }));
      });
      listed(branches[0]!).set(n('MediaBox'), doc.context.obj([0, 0, 250, 450]));
      for (const [key, value] of doc.context.obj({ MediaBox: [0, 0, 500, 360], CropBox: [20, 10, 480, 350], Rotate: 90 }).entries()) listed(branches[1]!).set(key, value);
    });
    const { pages } = await read(bytes);
    const places = [1, 2, 4];
    for (const place of places) expect(pages[place]).toEqual({ ...pages[1], width, height });

    for (const place of places) {
      const signed = await run(bytes, {}, [write(place, 'Here')], null);
      // Some of them are now objects of their own.
      expect(signed.pages).toEqual(pages.map((page) => ({ ...page, ref: expect.anything() })));
      const [before, now] = [await textOn(bytes, place + 1), await textOn(signed.bytes, place + 1)];
      expect(now).toEqual([...before, { text: 'Here', x: expect.closeTo(60), y: expect.closeTo(50 + BASELINE * 12), size: expect.closeTo(12) }]);
      const listed = await placesIn(signed.bytes);
      for (const other of places) {
        expect(listed[other]!.parent).toBe(listed[other]!.branch);
        if (other !== place) expect(await look(signed.bytes, other)).toBe(await look(bytes, other));
      }
    }
  });

  test.each<[string, (tree: Branch, ...rest: Parameters<Change>) => void]>([
    ['two branches have one list of pages', (tree, { context }, listed) => {
      const list = context.register(listed(tree[0]!).lookup(n('Kids'))!);
      for (const branch of tree) listed(branch).set(n('Kids'), list);
    }],
    ['a branch is written out where it is listed', (tree, _, listed) => listed(tree).lookup(n('Kids'), PDFArray).set(1, listed(tree[1]!))],
    ['the whole tree is written out in the catalog', (tree, { catalog }, listed) => catalog.set(n('Pages'), listed(tree))],
  ])('stay apart also when %s', async (_, change) => {
    const tree: Branch = [['a', 'b'], ['a', 'b']];
    const bytes = await listing(tree, (...parts) => change(tree, ...parts));
    const { bytes: signed } = await run(bytes, {}, [write(0, 'Here'), write(2, 'There')], null);
    expect(await texts(signed)).toEqual([['Page a', 'Here'], ['Page b'], ['Page a', 'There'], ['Page b']]);
    const listed = await placesIn(signed);
    for (const place of [0, 2]) expect(listed[place]!.parent).toBe(listed[place]!.branch);
  });

  test('leave links, bookmarks, articles and the structure for screen readers leading to the first place', async () => {
    const bytes = await listing(['b', 'a', 'c', 'a', 'd'], (doc, listed, refs) => {
      const { context } = doc;
      const Dest = [refs.get('a')!, 'Fit'];
      for (const [one, StructParent] of [['b', 1], ['a', 2]] as const) {
        listed(one).set(n('Annots'), context.obj([context.register(context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9], Dest, StructParent }))]));
      }
      for (const [key, value] of context.obj({ StructParents: 0, B: [] }).entries()) listed('a').set(key, value);
      const outline = context.nextRef();
      const bookmark = context.register(context.obj({ Title: PDFString.of('Chapter'), Parent: outline, Dest }));
      context.assign(outline, context.obj({ Type: 'Outlines', First: bookmark, Last: bookmark, Count: 1 }));
      doc.catalog.set(n('Outlines'), outline);
    });
    const leadTo = async (file: Uint8Array) => {
      // Not the pages first, as `read` does: pdf.js would remember where it has met each of them, and not look for its parents.
      const doc = await getDocument({ data: file.slice(), verbosity: 0 }).promise;
      const [link] = (await (await doc.getPage(1)).getAnnotations()) as { dest: [{ num: number; gen: number }] }[];
      const [bookmark] = await doc.getOutline();
      return Promise.all([link!.dest, bookmark!.dest as [{ num: number; gen: number }]].map(([page]) => doc.getPageIndex(page)));
    };
    expect(await leadTo(bytes)).toEqual([1, 1]);
    for (const places of [[1], [3], [1, 3]]) {
      const { bytes: signed } = await run(bytes, {}, places.map((page) => write(page, 'Here')), null);
      expect(await leadTo(signed)).toEqual([1, 1]);
      const [, first, , second] = (await PDFDocument.load(signed)).getPages().map(({ node }) => node) as [PDFPageLeaf, PDFPageLeaf, PDFPageLeaf, PDFPageLeaf];
      for (const key of ['StructParents', 'B']) expect([first, second].map((node) => node.has(n(key)))).toEqual([true, false]);
      expect([first, second].map((node) => node.Annots()!.lookup(0, PDFDict).has(n('StructParent')))).toEqual([true, false]);
    }
  });

  /** One of each kind. Most programs write a field and its only widget as one object, and pdf-lib as two. */
  async function form(merged: boolean): Promise<Uint8Array> {
    const doc = await PDFDocument.load(await listing(['a', 'a', 'b']));
    const page = doc.getPage(0);
    const made = doc.getForm();
    const [name, agree, city] = [made.createTextField('name'), made.createCheckBox('agree'), made.createDropdown('city')];
    name.addToPage(page, { x: 40, y: 250, width: 120, height: 20 });
    agree.addToPage(page, { x: 40, y: 220, width: 12, height: 12 });
    city.addOptions(['Sofia', 'Varna']);
    city.addToPage(page, { x: 40, y: 190, width: 120, height: 20 });
    const group = made.createRadioGroup('sex');
    group.addOptionToPage('man', page, { x: 40, y: 160, width: 12, height: 12 });
    group.addOptionToPage('woman', page, { x: 80, y: 160, width: 12, height: 12 });
    for (const { acroField, ref } of merged ? [name, agree, city] : []) {
      const annotations = page.node.Annots()!;
      annotations.set(annotations.indexOf(acroField.Kids()!.get(0))!, ref);
      for (const [key, value] of acroField.getWidgets()[0]!.dict.entries()) if (key !== PARENT) acroField.dict.set(key, value);
      acroField.dict.delete(n('Kids'));
    }
    made.acroForm.dict.set(n('CO'), doc.context.obj([name.ref]));
    return doc.save({ updateFieldAppearances: false });
  }

  test.each([[true], [false]])('leave its form one form, filled in both places at once (field and widget are one object: %s)', async (merged) => {
    const pick = (widgets: Widget[], field: string, which = 0) => widgets.filter((widget) => widget.field === field)[which]!.id;
    const bytes = await form(merged);
    const { widgets } = await read(bytes);
    expect(widgets.map((widget) => widget.page)).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 1]);
    const changes = { name: 'Иван', agree: pick(widgets, 'agree'), city: ['Varna'], sex: pick(widgets, 'sex', 1) };

    // With nothing drawn on it, it stays one page in two places.
    const filled = await run(bytes, changes, [], null);
    expect(filled.values).toEqual(changes);
    expect(await look(filled.bytes, 0)).toBe(await look(filled.bytes, 1));

    // Two pages have widgets of their own, and share the fields.
    const signed = await run(bytes, changes, [write(1, 'Here')], null);
    expect(await look(signed.bytes, 0)).toBe(await look(filled.bytes, 0));
    expect(signed.widgets.map((widget) => widget.page)).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 1]);
    expect(new Set(signed.widgets.map((widget) => widget.id)).size).toBe(10);
    const saved = (await PDFDocument.load(signed.bytes)).getForm();
    expect(saved.getFields().map((field) => [field.getName(), field.acroField.getWidgets().length])).toEqual([['name', 2], ['agree', 2], ['city', 2], ['sex', 4]]);
    expect(saved.getDropdown('city').getOptions()).toEqual(['Sofia', 'Varna']);
    expect(saved.acroForm.dict.lookup(n('CO'), PDFArray).asArray()).toEqual([saved.getField('name').ref]);

    // So whoever changes the form after that does it in both places at once.
    const again = await run(signed.bytes, { name: 'Мария', agree: '', city: ['Sofia'], sex: pick(signed.widgets, 'sex') }, [], null);
    for (const page of [1, 2]) {
      const written = await drawnFieldText(again.bytes, page);
      for (const text of ['Мария', 'Sofia']) expect(written).toContain(text);
    }
    expect((await appearanceStates(again.bytes, 'agree')).map((state) => state === 'Off')).toEqual([true, true]);
    expect((await appearanceStates(again.bytes, 'sex')).map((state) => state === 'Off')).toEqual([false, true, false, true]);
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
  // Nothing in the new file says that it is locked, so a program that goes by pdf-lib opens it too.
  expect((await PDFDocument.load(result.bytes)).isEncrypted).toBe(false);
  expect(Buffer.from(result.bytes).toString('latin1')).not.toContain('/Encrypt');
});

// What pdf-lib makes of a locked file when nothing is swept after it: every reader opens the
// new file, and pdf-lib takes it for locked. This tool made such files once, and others still do.
test.each([[''], ['тайна']])('a file that pdf-lib unlocked and now takes for locked can be filled (it was locked with "%s")', async (password) => {
  const locked = await PDFDocument.create();
  locked.getForm().createTextField('name').addToPage(locked.addPage(), { x: 50, y: 700, width: 200, height: 20 });
  locked.encrypt({ ownerPassword: 'owner', userPassword: password });
  const unlocked = await PDFDocument.load(await locked.save(), { password, updateMetadata: false });
  const source = await unlocked.save({ updateFieldAppearances: false });
  await expect(PDFDocument.load(source)).rejects.toThrow('encrypted');

  const item: Item = { id: '1', page: 0, kind: 'text', x: 9, y: 9, size: 12, text: 'Тук' };
  const result = await run(source, { name: 'Иван' }, [item], null);
  expect(result.values.name).toBe('Иван');
  expect((await textOn(result.bytes))[0]!.text).toBe('Тук');
  expect((await PDFDocument.load(result.bytes)).isEncrypted).toBe(false);
  expect(Buffer.from(result.bytes).toString('latin1')).not.toContain('/Encrypt');
});

test.each([[''], ['secret']])('files that are attached to the document stay in it, whichever way they are stored (password "%s")', async (password) => {
  const item: Item = { id: '1', page: 0, kind: 'text', x: 9, y: 9, size: 12, text: 'Тук' };
  const result = await run(attachedInEveryWay(password ? { lock: { revision: 4, user: password } } : {}), {}, [item], password);
  expect((await textOn(result.bytes)).map(({ text }) => text)).toContain('Тук');
  expect(await listedIn(result.bytes)).toEqual(EVERY_WAY);
});

test('characters the font cannot draw are reported, not lost', async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  const item: Item = { id: '1', page: 0, kind: 'text', x: 9, y: 9, size: 12, text: 'Да 😀' };
  await expect(run(await doc.save(), {}, [item])).rejects.toMatchObject({ characters: ['😀'] });
  await expect(run(await doc.save(), {}, [item])).rejects.toBeInstanceOf(UnsupportedCharactersError);
});

test('the shared text metrics are the ones in the font', () => {
  const parsed = (fontkit as unknown as { create(data: Uint8Array): Record<string, number> }).create(fontBytes('base'));
  expect(parsed.ascent! / parsed.unitsPerEm!).toBeCloseTo(ASCENT, 2);
  expect(-parsed.descent! / parsed.unitsPerEm!).toBeCloseTo(DESCENT, 2);
});

describe('scripts other than Latin, Cyrillic and Greek', () => {
  const place = (text: string): Item[] => [{ id: '1', page: 0, kind: 'text', x: 50, y: 50, size: 20, text }];
  const blank = async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    return doc.save();
  };
  const read = async (text: string, lang = 'en') => {
    const result = await run(await blank(), {}, place(text), '', lang);
    return { ...result, text: (await textOn(result.bytes)).map((item) => item.text).join('') };
  };

  test.each([
    ['中文测试', ['base', 'sc']],
    ['日本語のテスト', ['base', 'jp']],
    ['한국어 테스트', ['base', 'kr']],
    ['السلام عليكم', ['base', 'arabic']],
    ['नमस्ते', ['base', 'devanagari']],
    ['Обикновен текст 12', ['base']],
  ])('%s fetches only the fonts it needs', async (text, fonts) => {
    const result = await read(text);
    expect(result.loaded).toEqual(fonts);
    expect(result.bytes.length).toBeLessThan(60_000);
  });

  test.each(['中文测试', '日本語のテスト', '한국어 테스트', 'हिन्दी में क्षत्रिय र्कि'])('%s can be found as written', async (text) => {
    expect((await read(text)).text).toBe(text);
  });

  test('the interface language picks the look of shared characters, unless the text tells', async () => {
    expect((await read('東京', 'ja')).loaded).toEqual(['base', 'jp']);
    expect((await read('東京', 'zh')).loaded).toEqual(['base', 'sc']);
    expect((await read('東京の', 'zh')).loaded).toEqual(['base', 'jp']);
  });

  test('a field takes several scripts, and shows them', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    doc.getForm().createTextField('name').addToPage(page, { x: 50, y: 700, width: 300, height: 20 });
    const result = await run(await doc.save(), { name: 'Иван 王伟 Kim 김' });
    expect(result.values.name).toBe('Иван 王伟 Kim 김');
    expect((await drawnFieldText(result.bytes)).replaceAll(' ', '')).toBe('Иван王伟Kim김');
  });

  test('long Chinese text wraps inside a multi-line field', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const field = doc.getForm().createTextField('note');
    field.enableMultiline();
    field.addToPage(page, { x: 50, y: 500, width: 100, height: 200 });
    field.setFontSize(11);
    const result = await run(await doc.save(), { note: '这是一段很长的文字需要自动换行才能完整显示' });
    expect(result.values.note).toBe('这是一段很长的文字需要自动换行才能完整显示');
    const flat = await PDFDocument.load(result.bytes);
    flat.getForm().flatten({ updateFieldAppearances: false });
    const lines = await textOn(await flat.save());
    expect(new Set(lines.map((line) => Math.round(line.y))).size).toBeGreaterThan(2);
  });

  test.each([0, 90, 180, 270, -90, -180, 450, 45, -45, 89.9])('text keeps its place in a field that is turned by %s°, as its page is', async (angle) => {
    // It has room on one line.
    const text = '这一行文字在字段里放得下不需要换行';
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    page.node.set(PDFName.of('Rotate'), PDFNumber.of(angle));
    const field = doc.getForm().createTextField('note');
    field.enableMultiline();
    // On the screen it is 300 wide and 60 high, whichever way the page is turned.
    const [width, height] = Math.abs(angle % 180) === 90 ? [60, 300] : [300, 60];
    field.addToPage(page, { x: 100, y: 200, width, height, borderWidth: 0 });
    field.setFontSize(12);
    field.acroField.getWidgets()[0]!.getOrCreateAppearanceCharacteristics().setRotation(angle);
    const result = await run(await doc.save({ updateFieldAppearances: false }), { note: text });

    const flat = await PDFDocument.load(result.bytes);
    flat.getForm().flatten({ updateFieldAppearances: false });
    const { rect } = result.widgets[0]!;
    const lines = await textOn(await flat.save());
    expect(lines.map((line) => [line.text, Math.round(line.x - rect.x), Math.round(line.y - rect.y)])).toEqual([[text, 3, 14]]);
  });
});

describe('text layout', () => {
  const writer = async (...texts: string[]) => {
    const created = await TextWriter.create(await PDFDocument.create(), async (id) => fontBytes(id), 'en');
    await created.prepare(texts);
    return created;
  };
  const seen = async (text: string) => {
    const line = (await writer(text)).layout(text);
    return line.runs.map((run) => String.fromCodePoint(...run.glyphs.flatMap((glyph) => glyph.codePoints))).join('');
  };

  test('digits keep their order inside Arabic, and brackets are mirrored', async () => {
    expect(await seen('رقم 123')).toBe('123 مقر');
    expect(await seen('رقم ١٢٣')).toBe('١٢٣ مقر');
    expect(await seen('ب (ج)')).toBe('(ج) ب');
    expect(await seen('שלום abc')).toBe('abc םולש');
    expect(await seen('abc שלום def')).toBe('abc םולש def');
  });

  test('Arabic letters take their joined forms', async () => {
    const created = await writer('ب');
    expect(created.layout('ببب').width).toBeLessThan(created.layout('ب').width * 2.5);
  });

  test('a vowel mark is drawn above the doubling mark, however it was typed', async () => {
    for (const text of ['م\u064e\u0651', 'م\u0651\u064e']) {
      const [run] = (await writer(text)).layout(text).runs;
      expect(run!.glyphs.map((glyph) => glyph.codePoints[0])).toEqual([0x64e, 0x651, 0x645]);
      // The letter is drawn together with its signs, in the order they are written.
      const [, , vowel] = run!.glyphs.at(-1)!.parts;
      expect(vowel!.y).toBeGreaterThan(0);
    }
  });

  test('Hindi signs that are drawn before their letter still read after it', async () => {
    const text = 'नकि';
    const [run] = (await writer(text)).layout(text).runs;
    expect(run!.glyphs.map((glyph) => glyph.codePoints)).toEqual([[0x928], [0x915], [0x93f]]);
  });

  test('direction marks are dropped, not reported', async () => {
    const created = await writer();
    expect(await created.prepare(['a\u200eb'])).toEqual([]);
    expect(created.layout('a\u200eb').width).toBeCloseTo(created.layout('ab').width, 3);
  });

  test('direction follows the first letter', () => {
    expect(startsRight('12. سلام')).toBe(true);
    expect(startsRight('Да سلام')).toBe(false);
    expect(startsRight('')).toBe(false);
  });
});
