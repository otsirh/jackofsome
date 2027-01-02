import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFStream } from '@cantoo/pdf-lib';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { AnnotationMode, getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test, vi } from 'vitest';
import { exportPdf, LeftOutError } from '../src/engine/export.ts';
import { openPdf, type OpenedPdf } from '../src/engine/open.ts';
import { isOn } from '../src/engine/read.ts';
import type { FontId } from '../src/engine/scripts.ts';
import type { ButtonWidget, FieldValue, FieldValues, Widget } from '../src/engine/types.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
// pdf.js warns of all that is odd, and here that is nearly everything.
vi.spyOn(console, 'warn').mockImplementation(() => {});
const font = new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));

// ----------------------------------------------------- forms, written by hand

/** A dictionary of a PDF. What is not a dictionary itself stands here the way it is written in the file. */
interface Dict {
  [key: string]: string | Dict;
}

const written = (value: string | Dict): string =>
  typeof value === 'string' ? value : `<< ${Object.entries(value).map(([key, inside]) => `/${key} ${written(inside)}`).join(' ')} >>`;

/** The same dictionary with another value in one place, or with none there. "MK/BC" is the BC in its MK. */
function changed(dict: Dict, path: string, value: string | undefined): Dict {
  const [key, ...inside] = path.split('/') as [string, ...string[]];
  const { [key]: old = {}, ...others } = dict;
  const next = inside.length > 0 ? changed(typeof old === 'string' ? {} : old, inside.join('/'), value) : value;
  return next === undefined ? others : { ...others, [key]: next };
}

const ref = (id: number) => `${id} 0 R`;
const stream = (content: string, dict: Dict = {}) => `${written({ ...dict, Length: `${content.length}` })}\nstream\n${content}\nendstream`;
const drawing = (code: string) => stream(code, { Type: '/XObject', Subtype: '/Form', BBox: '[0 0 20 20]' });
/** What fields can point to: how a box looks when it is on and when it is off, and things that are no use to anyone. The pages do not belong there either. */
const [CATALOG, PAGES, PAGE, ON, OFF, ITSELF, STREAM, BROKEN, NOTHING] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const SHARED = {
  [ON]: drawing('5 5 10 10 re f'), [OFF]: drawing('1 1 18 18 re S'), [ITSELF]: ref(ITSELF), [STREAM]: stream('abc'), [BROKEN]: stream('abc', { Filter: '/FlateDecode' }),
};
const FIRST = 10;

/** The objects that a form is made of, and which of them the form and the page list. */
interface Form {
  objects: Dict[];
  fields: string[];
  places: string[];
}

/** Adds the objects of a field to a form. What has a parent is not listed in the form, and what has no place is not on the page. The first object can be made odd. */
function add({ objects, fields, places }: Form, field: (id: number) => Dict[], odd = (object: Dict, _id: number) => object): void {
  const id = FIRST + objects.length;
  for (const [index, object] of field(id).entries()) {
    if (!object.Parent) fields.push(ref(id + index));
    if (object.Rect) places.push(ref(id + index));
    objects.push(index === 0 ? odd(object, id) : object);
  }
}

/** A form of these fields, each of a single object. */
function formOf(...fields: Dict[]): Form {
  const form: Form = { objects: [], fields: [], places: [] };
  for (const field of fields) add(form, () => [field]);
  return form;
}

/** A file of one page with this form. The page has its size from the tree it hangs in. */
function file({ objects, fields, places }: Form, odd = (catalog: Dict) => catalog): File {
  const all: Record<number, string> = {
    [CATALOG]: written(odd({ Type: '/Catalog', Pages: ref(PAGES), AcroForm: { DA: '(/Helv 0 Tf 0 g)', Fields: `[${fields.join(' ')}]` } })),
    [PAGES]: written({ Type: '/Pages', Kids: `[${ref(PAGE)}]`, Count: '1', MediaBox: '[0 0 600 800]' }),
    [PAGE]: written({ Type: '/Page', Parent: ref(PAGES), Annots: `[${places.join(' ')}]` }),
    ...SHARED,
    ...Object.fromEntries(objects.map((object, index) => [FIRST + index, written(object)])),
  };
  const size = FIRST + objects.length;
  const table = Array.from({ length: size }, () => '0000000000 65535 f \n');
  let text = '%PDF-1.7\n';
  for (const [id, object] of Object.entries(all)) {
    table[Number(id)] = `${String(text.length).padStart(10, '0')} 00000 n \n`;
    text += `${id} 0 obj\n${object}\nendobj\n`;
  }
  text += `xref\n0 ${size}\n${table.join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${text.length}\n%%EOF\n`;
  return new File([Buffer.from(text, 'latin1')], 'form.pdf');
}

/** With this flag in the form, readers draw all the fields themselves, unless whoever saves it draws them all. */
const drawnByReaders = (catalog: Dict) => changed(catalog, 'AcroForm/NeedAppearances', 'true');

// ------------------------------------------------------------ kinds of fields

const at = (up: number, width = 200): Dict => ({
  Type: '/Annot', Subtype: '/Widget', F: '4', Rect: `[100 ${up} ${100 + width} ${up + 20}]`, MK: { BC: '[0 0 1]', BG: '[1 1 0.5]', R: '0' }, BS: { W: '1', S: '/S' },
});
const NORMAL: Dict = { ...at(700), FT: '/Tx', T: '(normal)' };
const LINE: Dict = { FT: '/Tx', V: '(old)', DA: '(/Helv 0 Tf 0 g)' };
const CHOICE: Dict = { FT: '/Ch', V: '(two)', Opt: '[[(1) (one)] (two)]', DA: '(/Helv 0 Tf 0 g)' };
const BOX: Dict = { FT: '/Btn', V: '/Off' };
const RADIO: Dict = { ...BOX, Ff: `${1 << 15}` };
/** A box that is off, and has this name for being on. */
const box = (on = 'Yes'): Dict => ({ ...at(600, 20), AS: '/Off', AP: { N: { [on]: ref(ON), Off: ref(OFF) } } });

/**
 * One of each kind. The first object is the one that is made odd: a field of a single object, what
 * several places have in common, or one of the places.
 */
const KINDS: Record<string, (id: number, name: string) => Dict[]> = {
  'a line': (_, T) => [{ ...at(500), ...LINE, T }],
  'a comb': (_, T) => [{ ...at(500), ...LINE, T, Ff: `${1 << 24}`, MaxLen: '4' }],
  'a menu': (_, T) => [{ ...at(500), ...CHOICE, T, Ff: `${1 << 17}` }],
  'a list': (_, T) => [{ ...at(500), ...CHOICE, T }],
  'a box': (_, T) => [{ ...box(), ...BOX, T }],
  'a ticked box': (_, T) => [{ ...box(), ...BOX, T, V: '/Yes', AS: '/Yes' }],
  'lines in two places': (id, T) => [{ ...LINE, T, Ff: `${1 << 12}`, Kids: `[${ref(id + 1)} ${ref(id + 2)}]` }, { ...at(500), Parent: ref(id) }, { ...at(400), Parent: ref(id) }],
  'one place of a line': (id, T) => [{ ...at(500), Parent: ref(id + 1) }, { ...LINE, T, Kids: `[${ref(id)} ${ref(id + 2)}]` }, { ...at(400), Parent: ref(id + 1) }],
  'radio buttons': (id, T) => [{ ...RADIO, T, Kids: `[${ref(id + 1)} ${ref(id + 2)}]` }, { ...box('a'), Parent: ref(id) }, { ...box('b'), Parent: ref(id) }],
  'one radio button': (id, T) => [{ ...box(), Parent: ref(id + 1) }, { ...RADIO, T, Kids: `[${ref(id)} ${ref(id + 2)}]` }, { ...box('b'), Parent: ref(id + 1) }],
};

// ------------------------------------------------- filling in and looking back

const typed = 'Ново';
/** What a person could do with a field: write in it, choose the first option, or turn a box on or off. */
function something(widget: Widget, values: FieldValues): FieldValue {
  if (widget.kind === 'text') return typed;
  if (widget.kind === 'choice') return widget.options.slice(0, 1).map(({ value }) => value);
  return values[widget.field] === widget.id ? '' : widget.id;
}

/** What the fields of a file hold once it is saved. Those that had a name in common have their own by then, so it goes by the places. */
function heldIn(again: OpenedPdf, { widgets }: OpenedPdf): FieldValues {
  const keys = new Map(widgets.map(({ id, field }) => [id, field]));
  // A place that pdf.js could not show before may be there now. Its field is not new.
  return Object.fromEntries(again.widgets.map(({ id, field }) => [keys.get(id) ?? field, again.values[field]!]));
}

const fill = (pdf: OpenedPdf, changes: FieldValues) => exportPdf({ ...pdf, changes, items: [], loadFont: async () => font, lang: 'en' });
const reopen = (bytes: Uint8Array, password?: string) => openPdf(new File([new Uint8Array(bytes)], 'filled.pdf'), password);

/** What pdf.js makes of each place on the page: the value it has, the text that is drawn there, the size of its letters, and all the colors. */
async function placesOf({ doc }: OpenedPdf) {
  const page = await doc.getPage(1);
  const places = new Map((await page.getAnnotations()).map(({ id, fieldValue }) => [id as string, { value: fieldValue as FieldValue | null, text: '', size: 0, colors: [] as string[] }]));
  const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: AnnotationMode.ENABLE });
  let place: ReturnType<typeof places.get>;
  for (const [index, operator] of fnArray.entries()) {
    const args = argsArray[index] as unknown[];
    if (operator === OPS.beginAnnotation) place = places.get(args[0] as string);
    else if (operator === OPS.endAnnotation) place = undefined;
    else if (operator === OPS.setFont && place) place.size = args[1] as number;
    else if (operator === OPS.setFillRGBColor || operator === OPS.setStrokeRGBColor) place?.colors.push(args[0] as string);
    else if (operator === OPS.showText && place) place.text += (args[0] as { unicode?: string }[]).map(({ unicode = '' }) => unicode).join('');
  }
  return places;
}

/** Whether a reader shows a box as on: it is in a state other than off, and there is a drawing for that. */
function showsOn(doc: PDFDocument, { id }: Widget): boolean {
  const lookup = (dict: unknown, name: PDFName) => (dict instanceof PDFDict ? dict.lookup(name) : undefined);
  const dict = doc.context.lookup(PDFRef.of(Number.parseInt(id, 10)));
  const state = lookup(dict, PDFName.of('AS'));
  return state instanceof PDFName && state !== PDFName.of('Off') && lookup(lookup(lookup(dict, PDFName.of('AP')), PDFName.of('N')), state) instanceof PDFStream;
}

/** The places that do not show what was entered in their field. Or, if that was left alone, what they hold; only readers do not agree on what a box holds then. */
async function wrongIn(pdf: OpenedPdf, changes: FieldValues): Promise<string[]> {
  const [places, doc] = [await placesOf(pdf), await PDFDocument.load(pdf.bytes)];
  return pdf.widgets.filter((widget) => {
    const entered = changes[widget.field];
    if (widget.kind === 'checkbox' || widget.kind === 'radio') {
      const chosen = pdf.widgets.find((other): other is ButtonWidget => other.id === entered);
      return entered !== undefined && showsOn(doc, widget) !== isOn(widget, chosen);
    }
    const { value: held, text } = places.get(widget.id)!;
    const value = entered ?? held ?? '';
    if (widget.kind === 'password') return text.includes(value as string);
    const shown = widget.kind === 'choice'
      ? widget.options.find((option) => option.value === value[0])?.label ?? ''
      : (value as string).slice(0, widget.kind === 'text' && widget.comb ? widget.maxLength : undefined);
    return !text.includes(shown);
  }).map(({ field }) => field);
}

// --------------------------------------------------------------------- tests

describe('an odd entry', () => {
  /** Of any other kind than readers expect, or none at all, or a reference to nothing, to itself or to the field. */
  const ODD = [
    undefined, 'null', 'true', '-1', '2.5', '9999999999', '(x)', '/X', '[]', '[null 1]', '<< >>', ref(STREAM), ref(NOTHING), ref(ITSELF), 'SELF',
  ];
  /** What a field says of what it holds and how it looks, with entries of the right kind that make no sense all the same. */
  const KEYS: Record<string, string[]> = {
    T: ['()', '(constructor)', '(__proto__)', '(a.b)'], TU: [], FT: [], Ff: [], DV: [], TI: [], Type: ['/Page', '/Pages', '/Catalog'], Subtype: [], F: [], AS: [],
    Parent: [ref(PAGE), ref(PAGES)],
    V: ['[(two) (1)]', '[null (two)]', '(nowhere)', '/Nowhere'],
    DA: ['(255 0 0 rg /Helv 12 Tf)', '(100 0 0 0 k /Helv 12 Tf)', '(-1 g)', '(/Helv 99999 Tf 0 g)', '(/Helv -9 Tf 0 g)', '(/Helv 0.001 Tf)', '(Tf 0 0 rg)'],
    Q: ['3'],
    MaxLen: ['0', '99999'],
    Opt: ['[[(two)] [] [null null] null 5]', '[[(1) (one) (more)] [(1) (again)]]'],
    I: ['[99]', '[-1]', '[1 0]', '[(x)]'],
    Kids: ['[SELF]', `[${ref(NOTHING)} 5 (x)]`, `[${ref(PAGE)} ${ref(PAGES)}]`],
    Rect: ['[300 720 100 700]', '[0 0 0 0]', '[100 700 300]', '[100 700 300 720 5]', '[(x) 700 300 720]'],
    AP: [], 'AP/N': [`<< /No ${ref(ON)} /Yes ${ref(OFF)} >>`], 'AP/N/Yes': [], 'AP/N/Off': [],
    MK: [], 'MK/BC': ['[300 0 0]', '[1 2]', '[1 2 3 4 5]', '[(x) 0 0]'], 'MK/BG': [], 'MK/CA': [], 'MK/R': ['45', '-90', '450'],
    BS: [], 'BS/W': ['99999'], 'BS/S': [], 'BS/D': ['[0 0]', '[-3]'], Border: ['[0 0]', '[0 0 99999 [0]]'],
  };
  /** What is of no use for either. */
  const OTHERS = ['TM', 'RV', 'DS', 'P', 'NM', 'M', 'AP/D', 'C', 'H', 'A', 'AA', 'DR', 'OC', 'StructParent', 'Contents', 'Lang', 'BM', 'CA'];
  const FORM_KEYS: Record<string, string[]> = {
    Type: ['/Page', '/Pages', '/Font'], AcroForm: [], 'AcroForm/Fields': [`[${ref(CATALOG)} ${ref(PAGE)} ${ref(PAGES)}]`],
    'AcroForm/DA': [], 'AcroForm/Q': [], 'AcroForm/DR': [], 'AcroForm/CO': [], 'AcroForm/SigFlags': [], 'AcroForm/NeedAppearances': [],
  };

  /** Adds a field of each kind. Every other one is to be left alone, and in the next round it is the others. */
  function addAll(form: Form, round: number, what: string, odd: (object: Dict, id: number) => Dict): void {
    for (const [index, [kind, field]] of Object.entries(KINDS).entries()) {
      add(form, (id) => field(id, `(${(round + index) % 2 === 0 ? 'filled in' : 'left alone'}: ${kind}, ${what})`), odd);
    }
  }

  /** Fills in all that is not to be left alone. Opened again, the form has to hold and to show that, and all else that it did before. */
  async function check(source: File): Promise<void> {
    const opened = await openPdf(source);
    const changes: Record<string, FieldValue> = { normal: typed };
    for (const widget of opened.widgets) {
      // One of the odd numbers says that a field is for a password, and nobody can write into that.
      if (!widget.field.startsWith('left alone') && widget.kind !== 'password') changes[widget.field] ??= something(widget, opened.values);
    }
    const again = await reopen(await fill(opened, changes));
    expect(heldIn(again, opened)).toEqual({ ...opened.values, ...changes });
    expect(await wrongIn(again, changes)).toEqual([]);
    expect(again.pages).toEqual(opened.pages);
  }

  test.each(Object.keys(KEYS))('/%s in a field does not keep anything from being saved', async (key) => {
    const form = formOf(NORMAL);
    for (const [round, odd] of [...ODD, ...KEYS[key]!].entries()) {
      addAll(form, round, `/${key} ${odd}`, (object, id) => changed(object, key, odd?.replaceAll('SELF', ref(id))));
    }
    await check(file(form, drawnByReaders));
  });

  test('all else in a field does not keep anything from being saved', async () => {
    const form = formOf(NORMAL);
    for (const [round, odd] of ODD.entries()) {
      addAll(form, round, `${odd}`, (object, id) => OTHERS.reduce((dict, key) => changed(dict, key, odd?.replaceAll('SELF', ref(id))), object));
    }
    await check(file(form, drawnByReaders));
  });

  test.each(Object.keys(FORM_KEYS))('/%s in the file does not keep anything from being saved', async (key) => {
    for (const odd of [...ODD, ...FORM_KEYS[key]!]) {
      const form = formOf(NORMAL);
      for (const [kind, field] of Object.entries(KINDS)) add(form, (id) => field(id, `(${kind}, ${odd})`));
      await check(file(form, (catalog) => changed(catalog, key, odd?.replaceAll('SELF', ref(CATALOG)))));
    }
  });
});

describe('a name that is no text', () => {
  /** As pdf.js reads them by itself. `openDocument` would mend the form first. */
  const annotationsIn = async (pdf: File | Uint8Array) => {
    const data = new Uint8Array(pdf instanceof File ? await pdf.arrayBuffer() : pdf);
    return (await (await getDocument({ data }).promise).getPage(1)).getAnnotations();
  };
  /** Two radio buttons, and the first of them has a name of its own. */
  const group = (T: string) => (id: number): Dict[] => [
    { ...RADIO, T: '(way)', Kids: `[${ref(id + 1)} ${ref(id + 2)}]` }, { ...box('a'), T, Parent: ref(id) }, { ...box('b'), Parent: ref(id) },
  ];

  test.each([
    ['null', 'null'], ['a reference to nothing', ref(NOTHING)], ['an array', '[200 200 0 0]'], ['a stream', ref(STREAM)],
  ])('%s: the other fields are shown and filled in, and the new file is without it', async (_, T) => {
    // In an action the same letter does not stand for a name, but for the fields to be hidden.
    const form = formOf({ ...NORMAL, A: ref(FIRST + 1) });
    form.objects.push({ S: '/Hide', T: '[(normal)]' });
    add(form, () => [{ ...at(500), ...LINE, T }]);
    add(form, (id) => [{ ...RADIO, T, Kids: `[${ref(id + 1)}]` }, { ...box(), Parent: ref(id) }]);
    add(form, group(T));
    const source = file(form);
    // Not even the page would be shown by pdf.js, here or in any browser and program that uses it.
    await expect(annotationsIn(source)).rejects.toThrow();

    const opened = await openPdf(source);
    expect(opened.widgets.map(({ field }) => field)).toEqual(['normal', 'way', 'way']);
    const changes = { normal: typed, way: opened.widgets[1]!.id };
    const bytes = await fill(opened, changes);
    expect((await reopen(bytes)).values).toEqual(changes);
    expect(await annotationsIn(bytes)).toHaveLength(5);
    expect((await PDFDocument.load(bytes)).context.lookup(PDFRef.of(FIRST + 1), PDFDict).has(PDFName.of('T'))).toBe(true);
  });

  test('also in a field that the form does not list, but only its place', async () => {
    const form = formOf(NORMAL);
    add(form, (id) => [{ ...BOX, T: 'null', Kids: `[${ref(id + 1)}]` }, { ...box(), Parent: ref(id) }]);
    const source = file({ ...form, fields: form.places });
    await expect(annotationsIn(source)).rejects.toThrow();
    expect((await openPdf(source)).widgets.map(({ field }) => field)).toEqual(['normal']);
  });

  test.each(['-1', '/X', '[]', '()', '(own)'])('%s: a radio button with this name is still on when the file is opened again', async (T) => {
    const form = formOf();
    add(form, group(T));
    const opened = await openPdf(file(form));
    const { id, field } = opened.widgets[0]!;
    expect((await reopen(await fill(opened, { [field]: id }))).values).toEqual({ ...opened.values, [field]: id });
  });

  test('a file that cannot be read for another reason is still refused', async () => {
    await expect(openPdf(file({ ...formOf(NORMAL), places: ['(x)'] }, (catalog) => ({ ...catalog, Pages: ref(NOTHING) })))).rejects.toThrow('invalid');
  });
});

describe('radio buttons that exclude each other and stand for the same', () => {
  const form = formOf(NORMAL);
  add(form, (id) => [
    { ...RADIO, T: '(way)', Kids: `[${[1, 2, 3].map((index) => ref(id + index)).join(' ')}]` }, ...['Yes', 'Yes', 'No'].map((on) => ({ ...box(on), Parent: ref(id) })),
  ]);
  const buttonsIn = (pdf: OpenedPdf) => pdf.widgets.filter(({ field }) => field === 'way').map(({ id }) => id);

  test('the one that is on is shown when the file is opened again', async () => {
    let opened = await openPdf(file(form));
    const [first, second, third] = buttonsIn(opened);
    for (const id of [second!, first!, third!, second!]) {
      opened = await reopen(await fill(opened, { way: id }));
      expect(opened.values.way).toBe(id);
      const doc = await PDFDocument.load(opened.bytes);
      expect(opened.widgets.filter((widget) => widget.kind === 'radio' && showsOn(doc, widget)).map((widget) => widget.id)).toEqual([id]);
    }
    // What nobody touches stays that way.
    expect((await reopen(await fill(opened, { normal: typed }))).values).toEqual({ normal: typed, way: second });
  });

  test.each(['', 'secret'])('also in a file that is locked with "%s", and has a name that is no text', async (password) => {
    const opened = await openPdf(file({ ...form, objects: [...form.objects, { ...at(400), ...LINE, T: 'null' }], places: [...form.places, ref(FIRST + form.objects.length)] }));
    const second = buttonsIn(opened)[1]!;
    const doc = await PDFDocument.load(await fill(opened, { way: second }));
    doc.encrypt({ ownerPassword: 'owner', userPassword: password });
    const locked = await reopen(await doc.save(), password);
    expect(locked.values).toEqual({ normal: '', way: second });
    expect(locked.password).toBe(password);
    expect((await reopen(await fill(locked, { normal: typed }))).values).toEqual({ normal: typed, way: second });
  });
});

test('fields of the same name but of another kind have values of their own', async () => {
  const opened = await openPdf(file(formOf(
    { ...at(700), ...LINE, T: '(same)' }, { ...at(600), ...CHOICE, T: '(same)' }, { ...box(), ...BOX, T: '(same)' }, { ...at(500), ...LINE, T: '(same)' },
  )));
  const fields = opened.widgets.map(({ field }) => field);
  expect(fields.map((field) => opened.values[field])).toEqual(['old', ['two'], '', 'old']);
  const changes = { [fields[0]!]: typed, [fields[1]!]: ['1'] };
  expect(heldIn(await reopen(await fill(opened, changes)), opened)).toEqual({ ...opened.values, ...changes });
});

/** What the text looks like in a line that has this entry. */
async function lookOf(key: string, value: string) {
  const form = formOf({ ...changed({ ...at(700), ...LINE }, key, value), T: '(line)' });
  const [place] = (await placesOf(await reopen(await fill(await openPdf(file(form)), { line: typed })))).values();
  expect(place!.text).toBe(typed);
  return place!;
}

test.each([
  // Colors are often counted up to 255, and inks up to 100.
  ['DA', '(/Helv 12 Tf 255 0 0 rg)', '(/Helv 12 Tf 1 0 0 rg)'],
  ['DA', '(/Helv 12 Tf 51 102 0 rg)', '(/Helv 12 Tf 0.2 0.4 0 rg)'],
  ['DA', '(/Helv 12 Tf 51 g)', '(/Helv 12 Tf 0.2 g)'],
  ['DA', '(/Helv 12 Tf 100 0 50 0 k)', '(/Helv 12 Tf 1 0 0.5 0 k)'],
  ['DA', '(/Helv 12 Tf -1 0 1.5 rg)', '(/Helv 12 Tf 0 0 1 rg)'],
  ['MK/BC', '[255 0 0]', '[1 0 0]'],
  ['MK/BG', '[0 0 0 20]', '[0 0 0 0.2]'],
  // Letters of a size that nobody can have meant are as large as if the file left that open.
  ['DA', '(/Helv 99999 Tf 0 g)', '(/Helv 0 Tf 0 g)'],
  ['DA', '(/Helv 0.001 Tf 0 g)', '(/Helv 0 Tf 0 g)'],
  ['DA', '(/Helv -12 Tf 0 g)', '(/Helv 0 Tf 0 g)'],
  // Some programs save every space that they can.
  ['DA', '(/Helv 12Tf 0 0 1rg)', '(/Helv 12 Tf 0 0 1 rg)'],
  ['DA', '(0 0 1rg/Helv 12Tf)', '(/Helv 12 Tf 0 0 1 rg)'],
  ['DA', '(1 0 0 0k/Helv 12Tf)', '(/Helv 12 Tf 1 0 0 0 k)'],
  ['DA', '(/Helv 12 Tf0.2g)', '(/Helv 12 Tf 0.2 g)'],
  ['DA', '(/Helv 12 Tf % in blue\n0 0 1 rg)', '(/Helv 12 Tf 0 0 1 rg)'],
])('/%s %s looks like %s', async (key, odd, right) => {
  expect(await lookOf(key, odd)).toEqual(await lookOf(key, right));
});

test('a color that is out of range is not lost', async () => {
  expect((await lookOf('DA', '(/Helv 12 Tf 255 0 0 rg)')).colors).toContain('#ff0000');
});

test('places that neither the form nor their field lists are put back in both lists, and only once', async () => {
  const form = formOf();
  add(form, (id) => [{ ...LINE, T: '(lost)' }, { ...at(700), Parent: ref(id) }, { ...at(600), Parent: ref(id) }]);
  const bytes = await fill(await openPdf(file({ ...form, fields: [] })), { lost: typed });
  const { catalog } = await PDFDocument.load(bytes);
  const fields = catalog.lookup(PDFName.of('AcroForm'), PDFDict).lookup(PDFName.of('Fields'), PDFArray);
  expect(fields.toString()).toBe('[ 10 0 R ]');
  expect(fields.lookup(0, PDFDict).get(PDFName.of('Kids'))?.toString()).toBe('[ 11 0 R 12 0 R ]');
  expect([...(await placesOf(await reopen(bytes))).values()].map(({ text }) => text)).toEqual([typed, typed]);
});

describe('a field that is shown in two places', () => {
  const list = (...ids: number[]) => `[${ids.map(ref).join(' ')}]`;
  test.each<[string, (id: number, field: Dict, first: Dict, second: Dict) => Dict[]]>([
    ['it and its places are three objects', (id, field, first, second) => [{ ...field, Kids: list(id + 1, id + 2) }, { ...first, Parent: ref(id) }, { ...second, Parent: ref(id) }]],
    ['it is one object with the first place, and lists itself', (id, field, first, second) => [{ ...field, ...first, Kids: list(id, id + 1) }, { ...second, Parent: ref(id) }]],
    ['it is one object with the first place, and lists only the second', (id, field, first, second) => [{ ...field, ...first, Kids: list(id + 1) }, { ...second, Parent: ref(id) }]],
  ])('holds and shows in both what was entered in one of them: %s', async (_, objects) => {
    const form = formOf();
    add(form, (id) => objects(id, { ...LINE, T: '(line)' }, at(700), at(600)));
    add(form, (id) => objects(id, { ...CHOICE, T: '(choice)' }, at(500), at(400)));
    add(form, (id) => objects(id, { ...BOX, T: '(box)' }, box(), box()));
    add(form, (id) => objects(id, { ...RADIO, T: '(way)' }, box('a'), box('b')));
    const opened = await openPdf(file(form));
    expect(opened.widgets.map(({ field }) => field)).toEqual(['line', 'line', 'choice', 'choice', 'box', 'box', 'way', 'way']);
    for (const place of [0, 1]) {
      const changes = Object.fromEntries(opened.widgets.filter((_, index) => index % 2 === place).map((widget) => [widget.field, something(widget, opened.values)]));
      const again = await reopen(await fill(opened, changes));
      expect(again.values).toMatchObject({ line: typed, choice: ['1'], way: changes.way });
      expect(await wrongIn(again, changes)).toEqual([]);
    }
  });
});

// pdf-lib by itself cannot read an object with such a number in it. pdf.js can.
test('a field with a number of 400 digits in it is filled in like any other', async () => {
  const StructParent = '9'.repeat(400);
  const form = formOf({ ...at(700), ...LINE, T: '(odd)', StructParent });
  add(form, (id) => [
    { ...RADIO, T: '(way)', V: '/a', Kids: `[${ref(id + 1)} ${ref(id + 2)}]` }, { ...box('a'), AS: '/a', Parent: ref(id) }, { ...box('b'), Parent: ref(id), StructParent },
  ]);
  const opened = await openPdf(file(form));
  const changes = { odd: typed, way: opened.widgets[2]!.id };
  expect((await reopen(await fill(opened, changes))).values).toEqual(changes);
});

describe('a field that cannot be written', () => {
  // A place that is written into the list of the page is no object that could be found again.
  test('is named, and all else is in the file', async () => {
    const form = formOf(NORMAL);
    form.places.push(written({ ...at(600), ...LINE, T: '(odd)', TU: '(Your name)' }), written({ ...at(500), ...LINE, T: '(loose)' }));
    const opened = await openPdf(file(form));
    const error = await fill(opened, { normal: typed, odd: typed, loose: typed }).catch((error: unknown) => error as LeftOutError) as LeftOutError;
    expect(error).toBeInstanceOf(LeftOutError);
    expect(error.widgets.map(({ label, page }) => [label, page])).toEqual([['Your name', 0], ['loose', 0]]);
    expect((await reopen(error.bytes)).values).toEqual({ normal: typed, odd: 'old', loose: 'old' });
  });

  test('is a radio button: then its group stays as it was', async () => {
    const form = formOf(NORMAL);
    add(form, (id) => [{ ...RADIO, T: '(way)', V: '/a', Kids: `[${ref(id + 1)}]` }, { ...box('a'), AS: '/a', Parent: ref(id) }]);
    form.places.push(written({ ...box('b'), Parent: form.fields.at(-1)! }));
    const opened = await openPdf(file(form));
    const [, first, second] = opened.widgets;
    expect(opened.values.way).toBe(first!.id);
    const error = await fill(opened, { normal: typed, way: second!.id }).catch((error: unknown) => error as LeftOutError) as LeftOutError;
    expect(error.widgets.map(({ id }) => id)).toEqual([first!.id, second!.id]);
    expect((await reopen(error.bytes)).values).toEqual({ normal: typed, way: first!.id });
    expect(showsOn(await PDFDocument.load(error.bytes), first!)).toBe(true);
  });

  const flagIn = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).catalog.lookup(PDFName.of('AcroForm'), PDFDict).has(PDFName.of('NeedAppearances'));
  const other: Dict = { ...at(600), ...LINE, T: '(other)' };
  test.each([
    ['no object of its own', { ...formOf(NORMAL), places: [ref(FIRST), written(other)] }], ['a text that cannot be unpacked', formOf(NORMAL, { ...other, V: ref(BROKEN) })],
  ])('is one that nobody touched, with %s: readers go on drawing the form themselves', async (_, form) => {
    const fine = await fill(await openPdf(file(formOf(NORMAL, other), drawnByReaders)), { normal: typed });
    expect(await flagIn(fine)).toBe(false);
    const bytes = await fill(await openPdf(file(form, drawnByReaders)), { normal: typed });
    expect(await flagIn(bytes)).toBe(true);
    expect((await reopen(bytes)).values.normal).toBe(typed);
  });

  test('for want of a font can be written the next time, so everything waits for that', async () => {
    const opened = await openPdf(file(formOf(NORMAL)));
    const loadFont = (id: FontId) => (id === 'base' ? Promise.resolve(font) : Promise.reject(new Error('No connection')));
    await expect(exportPdf({ ...opened, changes: { normal: 'नमस्ते' }, items: [], loadFont, lang: 'en' })).rejects.toThrow('No connection');
  });
});

test('a box that nobody touched keeps its tick when readers no longer draw it', async () => {
  const TICKED = { ...at(600, 20), ...BOX, V: '/Yes', AS: '/Yes' };
  const opened = await openPdf(file(formOf(
    NORMAL, { ...TICKED, T: '(nothing drawn)' }, { ...TICKED, T: '(only drawn for off)', AP: { N: { Off: ref(OFF) } } }, { ...box(), ...BOX, T: '(in a state there is not)', AS: '/Other' },
  ), drawnByReaders));
  const doc = await PDFDocument.load(await fill(opened, { normal: typed }));
  expect(opened.widgets.slice(1).map((widget) => showsOn(doc, widget))).toEqual([true, true, false]);
});
