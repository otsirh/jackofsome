import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from '@cantoo/pdf-lib';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { describe, expect, test, vi } from 'vitest';
import { rawPdf, stream, type Stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { exportPdf } from '../src/engine/export.ts';
import { writtenTexts } from '../src/engine/needed.ts';
import { openPdf, type OpenedPdf } from '../src/engine/open.ts';
import { isOn } from '../src/engine/read.ts';
import type { ButtonWidget, FieldValue, FieldValues, Widget } from '../src/engine/types.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
const font = new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));

type Objects = Record<number, string | Stream>;
const [CATALOG, PAGES, FIRST, SECOND, HELVETICA, ON, OFF] = [1, 2, 3, 4, 5, 6, 7];
const ref = (id: number) => `${id} 0 R`;
const refs = (ids: number[]) => `[${ids.map(ref).join(' ')}]`;
const drawing = (commands: string) => stream(commands, `/Type /XObject /Subtype /Form /BBox [0 0 200 20] /Resources << /Font << /Helv ${ref(HELVETICA)} >> >>`);

/** What somebody has filled in. Of the two round buttons one is on. */
interface Answers {
  name: string;
  town: string;
  agrees: boolean;
  way: 'post' | 'courier';
  size: 'S' | 'L';
}
const IVAN: Answers = { name: 'Ivan Petrov', town: 'Sofia', agrees: true, way: 'post', size: 'S' };
const MARIA: Answers = { name: 'Maria Ilieva', town: 'Sofia', agrees: false, way: 'courier', size: 'L' };

/** How the file has the fields of both copies. */
interface Shape {
  /** The copies that the form lists. Without any there is no form at all. */
  listed: number[];
  /** Whether each field stands above its place, and the value with it. */
  isAbove?: boolean;
  /** Whether the fields of each copy hang below an object that has a name too. */
  isNested?: boolean;
  /** Whether both copies are on the same page. */
  isOnOnePage?: boolean;
  /** Whether nobody can see the fields of the second copy. */
  isSecondHidden?: boolean;
}

/** A text as a file has it, in letters that are not among the first 256 too. */
const written = (text: string) => `<FEFF${Array.from(text, (letter) => letter.charCodeAt(0).toString(16).padStart(4, '0')).join('')}>`;

/** The objects of one copy, from this number on, and which of them are fields and which are places on a page. */
function copyOf({ name, town, agrees, way, size }: Answers, first: number, up: number, { isAbove, isNested }: Shape) {
  const objects: Objects = {};
  const [fields, places]: [number[], number[]] = [[], []];
  let next = first;
  const add = (object: string | Stream) => {
    objects[next] = object;
    return next++;
  };
  const root = isNested ? next++ : undefined;
  const above = root ? `/Parent ${ref(root)}` : '';
  const at = (down: number, width = 200, left = 50) => `/Type /Annot /Subtype /Widget /F 4 /Rect [${left} ${up - down} ${left + width} ${up - down + 20}]`;
  const field = (says: string, ...shown: string[]) => {
    const id = next++;
    fields.push(id);
    const isWhole = shown.length === 1 && !isAbove;
    const kids = isWhole ? [] : shown.map((place) => add(`<< /Parent ${ref(id)} ${place} >>`));
    places.push(...(isWhole ? [id] : kids));
    objects[id] = `<< ${says} ${above} ${isWhole ? shown[0] : `/Kids ${refs(kids)}`} >>`;
  };
  const text = (T: string, V: string, down: number) =>
    field(`/FT /Tx /T (${T}) /V ${written(V)}`, `${at(down)} /AP << /N ${ref(add(drawing(`/Tx BMC BT /Helv 10 Tf 2 6 Td (${V}) Tj ET EMC`)))} >>`);
  const button = (value: string, isChosen: boolean, down: number, left = 50) =>
    `${at(down, 20, left)} /AS /${isChosen ? value : 'Off'} /AP << /N << /${value} ${ref(ON)} /Off ${ref(OFF)} >> >>`;
  text('name', name, 20);
  text('town', town, 50);
  field(`/FT /Btn /T (agrees) /V /${agrees ? 'Yes' : 'Off'}`, button('Yes', agrees, 80));
  field(`/FT /Btn /Ff ${1 << 15} /T (way) /V /${way}`, button('post', way === 'post', 110), button('courier', way === 'courier', 110, 90));
  field(`/FT /Ch /Ff ${1 << 17} /T (size) /V (${size}) /Opt [(S) (L)]`, at(140));
  if (root) objects[root] = `<< /T (form) /Kids ${refs(fields)} >>`;
  return { objects, places, fields: root ? [root] : fields, next };
}

/** Two copies of one form, each on a page of its own. */
function joined(copies: Answers[], shape: Shape, more = ''): File {
  const [one, other] = [copyOf(copies[0]!, 10, 780, shape)].flatMap((copy) => [copy, copyOf(copies[1]!, copy.next, shape.isOnOnePage ? 380 : 780, shape)]) as [ReturnType<typeof copyOf>, ReturnType<typeof copyOf>];
  if (shape.isSecondHidden) for (const [id, object] of Object.entries(other.objects)) if (typeof object === 'string') other.objects[Number(id)] = object.replace('/F 4', '/F 2');
  const listed = shape.listed.flatMap((copy) => [one, other][copy]!.fields);
  const places = shape.isOnOnePage ? [[...one.places, ...other.places], []] : [one.places, other.places];
  return fileOf({
    [CATALOG]: `<< /Type /Catalog /Pages ${ref(PAGES)} ${listed.length > 0 ? `/AcroForm << /DA (/Helv 0 Tf 0 g) /Fields ${refs(listed)} ${more} >>` : ''} >>`,
    [FIRST]: `<< /Type /Page /Parent ${ref(PAGES)} /Annots ${refs(places[0]!)} >>`,
    [SECOND]: `<< /Type /Page /Parent ${ref(PAGES)} /Annots ${refs(places[1]!)} >>`,
    ...one.objects, ...other.objects,
  });
}

function fileOf(objects: Objects): File {
  const { name, bytes } = rawPdf('joined.pdf', {
    [PAGES]: `<< /Type /Pages /Kids ${refs([FIRST, SECOND])} /Count 2 /MediaBox [0 0 600 800] >>`,
    [HELVETICA]: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    [ON]: drawing('4 4 12 12 re f'), [OFF]: drawing('1 1 18 18 re S'),
    ...objects,
  });
  return new File([new Uint8Array(bytes)], name);
}

const fill = (pdf: OpenedPdf, changes: FieldValues) => exportPdf({ ...pdf, changes, items: [], loadFont: async () => font, lang: 'en' });
const reopen = (bytes: Uint8Array) => openPdf(new File([new Uint8Array(bytes)], 'filled.pdf'));

const isButton = (widget: Widget): widget is ButtonWidget => widget.kind === 'checkbox' || widget.kind === 'radio';
/** What the editor shows in each place of the form. Of a button that is whether it is on. */
const shown = ({ widgets, values }: OpenedPdf, changes: FieldValues = {}): (FieldValue | boolean | undefined)[] => widgets.map((widget) => {
  const value = changes[widget.field] ?? values[widget.field];
  return isButton(widget) ? isOn(widget, widgets.filter(isButton).find(({ id }) => id === value)) : value;
});
const answers = ({ name, town, agrees, way, size }: Answers) => [name, town, agrees, way === 'post', way === 'courier', [size]];

/** What the file itself has drawn in each place: the letters, or whether a button is on. Of a list pdf.js does not tell. */
async function drawnIn({ bytes, doc }: OpenedPdf): Promise<(string | boolean)[]> {
  const { context } = await PDFDocument.load(bytes);
  const pages = await Promise.all([1, 2].map(async (number) => (await doc.getPage(number)).getAnnotations()));
  return pages.flat().filter(({ fieldType }) => fieldType !== 'Ch').map(({ id, fieldType, textContent }) => (fieldType === 'Btn'
    ? (context.lookup(PDFRef.of(Number.parseInt(id, 10))) as PDFDict).lookup(PDFName.of('AS')) !== PDFName.of('Off')
    : ((textContent ?? []) as string[]).join('')));
}

describe('two filled copies of one form in one file', () => {
  const PETAR: Answers = { name: 'Петър Ангелов', town: 'Варна', agrees: true, way: 'post', size: 'S' };
  const ELENA: Answers = { name: 'Елена Ангелова', town: 'Варна', agrees: false, way: 'courier', size: 'L' };
  /** All that somebody does who fills in the fields of these places like that. */
  const changesFor = (places: Widget[], { name, town, agrees, way, size }: Answers): FieldValues => {
    const [first, second, box, post, courier, list] = places as [Widget, Widget, Widget, Widget, Widget, Widget];
    return { [first.field]: name, [second.field]: town, [box.field]: agrees ? box.id : '', [post.field]: (way === 'post' ? post : courier).id, [list.field]: [size] };
  };

  test.each<[string, Shape]>([
    ['no form lists them, as pdf-lib leaves it', { listed: [] }],
    ['the form lists only the first copy', { listed: [0] }],
    ['the form lists only the second copy', { listed: [1] }],
    ['the values stand above the places', { listed: [0, 1], isAbove: true }],
    ['all fields of a copy hang below another object with a name', { listed: [0, 1], isNested: true }],
    ['and not even all of that is listed', { listed: [0], isAbove: true, isNested: true }],
    ['both are on one page', { listed: [0, 1], isOnOnePage: true }],
  ])('each shows what it holds, and is filled in by itself: %s', async (_, shape) => {
    const opened = await openPdf(joined([IVAN, MARIA], shape));
    expect(shown(opened)).toEqual([...answers(IVAN), ...answers(MARIA)]);

    for (const [changed, expected] of [[0, [ELENA, MARIA]], [1, [IVAN, PETAR]]] as const) {
      const places = opened.widgets.slice(changed * 6, changed * 6 + 6);
      const changes = changesFor(places, expected[changed]);
      // On the screen before it is in the file.
      expect(shown(opened, changes)).toEqual(expected.flatMap(answers));
      const again = await reopen(await fill(opened, changes));
      expect(shown(again)).toEqual(expected.flatMap(answers));
      expect(await drawnIn(again)).toEqual(expected.flatMap(answers).filter((answer) => !Array.isArray(answer)));
    }
  });

  /** The name that each place has in the file, with those above it. */
  const namesIn = async ({ doc }: OpenedPdf) => (await Promise.all([1, 2].map(async (number) => (await doc.getPage(number)).getAnnotations()))).flat().map(({ fieldName }) => fieldName);

  test('have names of their own in the new file where something was filled in, or other programs would take the two for one', async () => {
    const opened = await openPdf(joined([IVAN, MARIA], { listed: [0, 1], isNested: true }));
    const [first, second] = [0, 1].map(() => ['form.name', 'form.town', 'form.agrees', 'form.way', 'form.way', 'form.size']) as [string[], string[]];
    expect(await namesIn(opened)).toEqual([...first, ...second]);
    const again = await reopen(await fill(opened, { [opened.widgets[6]!.field]: 'Елена', [opened.widgets[9]!.field]: opened.widgets[9]!.id }));
    // The first one keeps the name that it has, and what nobody touched stays as it came.
    second.splice(0, 1, 'form.name_2');
    second.splice(3, 2, 'form.way_2', 'form.way_2');
    expect(await namesIn(again)).toEqual([...first, ...second]);
    expect(shown(again)).toEqual([...answers(IVAN), ...answers({ ...MARIA, name: 'Елена', way: 'post' })]);
    // And so it stays, whoever fills in that file once more.
    const third = await reopen(await fill(again, { [again.widgets[0]!.field]: 'Петър' }));
    expect(await namesIn(third)).toEqual([...first, ...second]);
  });

  test('do not run the script of the first one in the second, which would add up the wrong numbers', async () => {
    const shape: Shape = { listed: [0, 1] };
    const copy = copyOf(IVAN, 10, 780, shape);
    const [first, second] = [copy, copyOf(MARIA, copy.next, 780, shape)].map(({ fields }) => fields[0]!) as [number, number];
    const opened = await openPdf(joined([IVAN, MARIA], shape, `/CO ${refs([first, second])}`));
    const inOrder = async (bytes: Uint8Array) => {
      const order = (await PDFDocument.load(bytes)).catalog.lookup(PDFName.of('AcroForm'), PDFDict).lookup(PDFName.of('CO'), PDFArray);
      return order.asArray().map(String);
    };
    expect(await inOrder(await fill(opened, { [opened.widgets[1]!.field]: 'Варна' }))).toEqual([ref(first), ref(second)]);
    expect(await inOrder(await fill(opened, { [opened.widgets[6]!.field]: 'Елена' }))).toEqual([ref(first)]);
  });

  test.each([[false], [true]])('need the fonts for what each of them holds, if the file asks for all of it to be drawn anew (the second copy is hidden: %s)', async (isSecondHidden) => {
    const opened = await openPdf(joined([IVAN, { ...MARIA, name: 'Ελένη' }], { listed: [0, 1], isSecondHidden }, '/NeedAppearances true'));
    expect(opened.widgets).toHaveLength(isSecondHidden ? 6 : 12);
    const changes = { [opened.widgets[0]!.field]: 'Петър' };
    // They are fetched ahead, so nothing may be forgotten.
    expect(writtenTexts(opened, [], changes)).toEqual(expect.arrayContaining(['Петър', 'Ελένη']));
    expect(writtenTexts(opened, [], changes)).not.toContain('Ivan Petrov');
    if (isSecondHidden) return;
    expect(await drawnIn(await reopen(await fill(opened, changes)))).toEqual(['Петър', 'Sofia', true, true, false, 'Ελένη', 'Sofia', false, false, true]);
  });
});

describe('round buttons that are fields by themselves', () => {
  /** A file with these on each of its pages, as a program writes them that knows no groups. All have the same name. */
  const form = (...pages: { value: string; isOn?: boolean }[][]) => {
    const all = pages.flatMap((buttons, page) => buttons.map((button, index) => ({ ...button, page, left: 50 + 40 * index })));
    const on = (page: number) => refs(all.flatMap((button, index) => (button.page === page ? [10 + index] : [])));
    return fileOf({
      [CATALOG]: `<< /Type /Catalog /Pages ${ref(PAGES)} /AcroForm << /Fields ${refs(all.map((_, index) => 10 + index))} >> >>`,
      [FIRST]: `<< /Type /Page /Parent ${ref(PAGES)} /Annots ${on(0)} >>`,
      [SECOND]: `<< /Type /Page /Parent ${ref(PAGES)} /Annots ${on(1)} >>`,
      ...Object.fromEntries(all.map(({ value, isOn = false, left }, index) => [10 + index,
        `<< /Type /Annot /Subtype /Widget /F 4 /Rect [${left} 700 ${left + 20} 720] /FT /Btn /Ff ${1 << 15} /T (way) /V /${isOn ? value : 'Off'} /AS /${isOn ? value : 'Off'} /AP << /N << /${value} ${ref(ON)} /Off ${ref(OFF)} >> >> >>`])),
    });
  };

  test('exclude the others of their name, and not those of the next copy', async () => {
    const opened = await openPdf(form([{ value: 'post', isOn: true }, { value: 'courier' }], [{ value: 'post' }, { value: 'courier', isOn: true }]));
    expect(shown(opened)).toEqual([true, false, false, true]);
    const [, courier, post] = opened.widgets;
    const again = await reopen(await fill(opened, { [courier!.field]: courier!.id }));
    expect(shown(again)).toEqual([false, true, false, true]);
    expect(await drawnIn(again)).toEqual([false, true, false, true]);
    // In the new file each copy is still a choice, and another one than the first.
    expect(again.widgets.map(({ label }) => label)).toEqual(['way', 'way', 'way_2', 'way_2']);
    expect(shown(again, { [again.widgets[2]!.field]: post!.id })).toEqual([false, true, true, false]);
  });

  test('are still one choice if that goes on on the next page', async () => {
    const opened = await openPdf(form([{ value: 'post', isOn: true }, { value: 'courier' }], [{ value: 'pigeon' }]));
    expect(shown(opened)).toEqual([true, false, false]);
    const pigeon = opened.widgets[2]!;
    const again = await reopen(await fill(opened, { [pigeon.field]: pigeon.id }));
    expect(await drawnIn(again)).toEqual([false, false, true]);
    expect(again.widgets.map(({ label }) => label)).toEqual(['way', 'way', 'way']);
  });
});
