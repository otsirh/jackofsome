import { PDFDocument } from '@cantoo/pdf-lib';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test, vi } from 'vitest';
import type { TestFile } from '../../../packages/e2e/src/files.ts';
import { invoice, scriptedForm, type ScriptedField } from '../../../packages/e2e/src/samples/scriptedForm.ts';
import { formOf, lookOf, looksOf, questionOf, toTell, withAnswer } from '../src/editor/answer.ts';
import { fillIn, type Entry, type Work } from '../src/editor/entry.ts';
import { exportPdf } from '../src/engine/export.ts';
import { runForm } from '../src/engine/form-scripts.ts';
import { openPdf } from '../src/engine/open.ts';
import { isApart } from '../src/engine/read.ts';
import { describe as told } from '../src/engine/run-form.ts';
import type { FieldValue, Widget } from '../src/engine/types.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
vi.stubGlobal('fetch', async (url: string) => new Response(new Uint8Array(await readFile(new URL(url))), { headers: { 'Content-Type': 'application/wasm' } }));
const PROGRAMS = new URL('../../../node_modules/pdfjs-dist/wasm/', import.meta.url).href;
const font = new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));
const money = (style = 0) => ({ K: `AFNumber_Keystroke(2, ${style}, 0, 0, "", true);`, F: `AFNumber_Format(2, ${style}, 0, 0, "", true);` });
const sum = (...of: string[]) => `AFSimple_Calculate("SUM", new Array(${of.map((name) => `"${name}"`).join()}));`;

/** A form that somebody fills in, the way the editor does it. */
async function begin({ bytes, name }: TestFile) {
  const pdf = await openPdf(new File([new Uint8Array(bytes)], name));
  const form = formOf(pdf);
  const { opened, ask } = await runForm(await told(pdf, 'en'), PROGRAMS);
  const blank: Work = { items: [], changes: {} };
  let work = withAnswer(form, blank, blank, opened);
  const valueIn = ({ changes }: Work, { field }: Widget): FieldValue => changes[field] ?? pdf.values[field] ?? '';
  const shown = (widget: Widget) => lookOf(form, work, widget) ?? valueIn(work, widget);
  return {
    pdf, form,
    work: () => work,
    /** Enters a value, and hears what comes of it later. */
    enter(field: string, value: FieldValue, from: Entry | null = null, typing = 'insertText', drop: object | null = null) {
      const widget = form.byField.get(field)![0]!;
      const next: Work[] = [];
      const keep = (change: (work: Work) => Work) => void next.push(change(work));
      const entry = fillIn(
        { present: work, set: keep, replace: keep, undo: () => {} }, from, { widget, value, typing, drop, hasScripts: true }, (work) => valueIn(work, widget),
      );
      work = next.at(-1) ?? work;
      return { entry, asked: work };
    },
    hear(asked: Work) {
      work = withAnswer(form, work, asked, ask(questionOf(form, asked)));
      return work;
    },
    fill(field: string, value: FieldValue) {
      return this.hear(this.enter(field, value).asked);
    },
    page: () => Object.fromEntries([...form.byField].map(([field, [widget]]) => [field, shown(widget!)])),
    tell: () => {
      const { refused, altered } = toTell(form, work);
      return { refused: refused.map(({ field }) => field), altered: altered.map(({ field }) => field) };
    },
    async save() {
      const places = [...pdf.widgets, ...pdf.aside.filter(({ field }) => field in work.changes)];
      const bytes = await exportPdf({ ...pdf, ...work, widgets: places, looks: looksOf(form, work), loadFont: async () => font, lang: 'en' });
      const values = (await PDFDocument.load(bytes)).getForm().getFields().map((field) => [field.getName(), field.acroField.dict.context.lookup(field.acroField.V())]);
      return { values: Object.fromEntries(values.map(([name, value]) => [name, (value as { decodeText?: () => string } | undefined)?.decodeText?.() ?? String(value ?? '')])), file: { name: 'saved.pdf', bytes } as TestFile };
    },
  };
}
const form = (fields: Record<string, ScriptedField>, more?: Parameters<typeof scriptedForm>[2]) => begin(scriptedForm('form.pdf', fields, more));

test('the page, the file and the form that goes on from it agree', async () => {
  const first = await begin(invoice());
  first.fill('quantity', '2');
  first.fill('price', '1,234.50');
  const page = { quantity: '2', price: '1,234.50', amount: '2,469.00', quantity2: '', price2: '', amount2: '0.00', total: '2,469.00', vat: '493.80', all: '2,962.80' };
  expect(first.page()).toEqual(page);
  const { values, file } = await first.save();
  expect(values).toEqual({ quantity: '2', price: '1234.50', amount: '2469', quantity2: '', price2: '', amount2: '0', total: '2469', vat: '493.8', all: '2962.8' });
  const again = await begin(file);
  // What the file shows, before anything has been worked out.
  expect(again.page()).toEqual(page);
  expect(again.work().changes).toEqual({});
  again.fill('quantity2', '1');
  again.fill('price2', '31');
  expect(again.page()).toMatchObject({ ...page, quantity2: '1', price2: '31.00', amount2: '31.00', total: '2,500.00', vat: '500.00', all: '3,000.00' });
});

test('a total that comes out the same is left alone, however the file writes it', async () => {
  const given = await form({ a: { value: '1' }, same: { value: '3.0', look: '3,0', isLocked: true, scripts: { C: sum('a'), F: 'event.value = event.value.replace(".", ",");' } }, other: { value: '4', isLocked: true, scripts: { C: sum('a') } } });
  given.fill('a', '3');
  expect(given.work().changes).toEqual({ a: '3', other: '3' });
  expect(given.page()).toEqual({ a: '3', same: '3,0', other: '3' });
});

test('a file that holds the right total and shows an old one gets it drawn anew', async () => {
  const given = await form({ a: { value: '1' }, old: { value: '3', look: '88.00', isLocked: true, places: 2, scripts: { ...money(), C: sum('a') } } });
  expect(given.page()).toEqual({ a: '1', old: '88.00' });
  given.fill('a', '3');
  expect(given.page()).toEqual({ a: '3', old: '3.00' });
  const { values, file } = await given.save();
  expect(values).toEqual({ a: '3', old: '3' });
  expect((await begin(file)).form.byField.get('old')!.map((widget) => widget.kind === 'text' && widget.look)).toEqual(['3.00', '3.00']);
});

test('a number that the file leaves to the reader to draw looks the way the form writes it, and is no change', async () => {
  const given = await begin(scriptedForm('form.pdf', { price: { value: '1234.5', scripts: money() }, name: { value: '1234.5' } }, { more: '/NeedAppearances true' }));
  expect(given.page()).toEqual({ price: '1,234.50', name: '1234.5' });
  expect(given.work().changes).toEqual({});
  // Nobody has changed it, so the file goes on leaving it to the reader.
  const { values, file } = await given.save();
  expect(values).toEqual({ price: '1234.5', name: '1234.5' });
  expect((await begin(file)).page()).toEqual({ price: '1,234.50', name: '1234.5' });
});

test('what is typed while the form still thinks stays, and is asked about in its turn', async () => {
  const filled = await form({ a: {}, b: {}, sum: { isLocked: true, scripts: { C: sum('a', 'b') } } });
  const first = filled.enter('a', '1');
  const second = filled.enter('b', '2', first.entry);
  filled.hear(first.asked);
  expect(filled.page()).toEqual({ a: '1', b: '2', sum: '1' });
  expect(filled.work().due).toEqual(second.asked.due);
  expect(filled.hear(filled.work()).due).toBeUndefined();
  expect(filled.page()).toEqual({ a: '1', b: '2', sum: '3' });
});

test('a text that is dragged from one field to another is one question, about both', async () => {
  const filled = await form({ a: { value: '5' }, b: {}, sum: { isLocked: true, scripts: { C: 'event.value = getField("a").value + "/" + getField("b").value;' } } });
  const drop = {};
  const { entry } = filled.enter('a', '', null, 'deleteByDrag', drop);
  const { asked } = filled.enter('b', '5', entry, 'insertFromDrop', drop);
  expect(asked.due).toHaveLength(2);
  filled.hear(asked);
  expect(filled.page()).toEqual({ a: '', b: '5', sum: '/5' });
});

test('a text that the form refuses stays, and one that it has changed is told of', async () => {
  const filled = await form({
    price: { scripts: money() }, code: { scripts: { V: 'if (event.value === "old") event.value = "new";' } }, loud: { scripts: { V: 'event.value = event.value.toUpperCase();' } },
    debt: { scripts: { V: 'event.value = -Math.abs(event.value);' } },
    sum: { isLocked: true, scripts: { C: sum('price') } },
  });
  filled.fill('price', 'five');
  filled.fill('loud', 'yes');
  expect([filled.page(), filled.tell()]).toEqual([{ price: 'five', code: '', loud: 'YES', debt: '', sum: '0' }, { refused: ['price'], altered: [] }]);
  expect((await filled.save()).values).toMatchObject({ price: 'five', sum: '0' });
  filled.fill('code', 'old');
  filled.fill('debt', '5');
  expect([filled.page(), filled.tell()]).toEqual([{ price: 'five', code: 'new', loud: 'YES', debt: '-5', sum: '0' }, { refused: ['price'], altered: ['code', 'debt'] }]);
  filled.fill('price', '5,5');
  expect([filled.page(), filled.tell()]).toEqual([{ price: '5.50', code: 'new', loud: 'YES', debt: '-5', sum: '5.5' }, { refused: [], altered: ['code', 'debt'] }]);
});

test('a total gets to all of its places, also where nobody sees it', async () => {
  const filled = await form({
    a: {}, sum: { isLocked: true, places: 2, scripts: { ...money(), C: sum('a') } }, unseen: { isHidden: true, scripts: { C: sum('a') } },
  });
  expect(filled.pdf.aside.map(({ field, isTotal, isHidden = false }) => ({ field, isTotal, isHidden }))).toEqual([
    { field: 'sum', isTotal: true, isHidden: false }, { field: 'sum', isTotal: true, isHidden: false }, { field: 'unseen', isTotal: true, isHidden: true },
  ]);
  filled.fill('a', '7');
  const { values, file } = await filled.save();
  expect(values).toEqual({ a: '7', sum: '7', unseen: '7' });
  const saved = await openPdf(new File([new Uint8Array(file.bytes)], file.name));
  expect(saved.aside.flatMap((widget) => (widget.kind === 'text' && !widget.isHidden ? [widget.look] : []))).toEqual(['7.00', '7.00']);
});

test('boxes and lists are told in the words of the form, and take what it says', async () => {
  const filled = await form({
    gift: { on: 'Wrap', scripts: { U: 'getField("size").value = event.target.value === "Wrap" ? "L" : "S";' } }, size: { options: ['S', 'L'] },
    thanks: { on: 'Card', isLocked: true, scripts: { C: 'event.value = getField("gift").value === "Wrap" ? "Card" : "Off";' } },
    both: { isLocked: true, scripts: { C: 'event.value = getField("gift").value + getField("size").value;' } },
  });
  const [gift, thanks] = ['gift', 'thanks'].map((name) => filled.form.byField.get(name)![0]!.id);
  filled.fill('gift', gift!);
  expect(filled.page()).toEqual({ gift, size: 'L', thanks, both: 'WrapL' });
  filled.fill('gift', '');
  expect(filled.page()).toEqual({ gift: '', size: 'S', thanks: '', both: 'OffS' });
});

test('of two copies of a form in one file the scripts know the first, and nothing in the other changes that', async () => {
  const { bytes } = scriptedForm('two.pdf', { a: {}, sum: { scripts: { C: sum('a') } }, b: {}, sun: { scripts: { C: sum('a') } } });
  const named = Buffer.from(bytes).toString('latin1').replace('/T (b)', '/T (a)').replace('/T (sun)', '/T (sum)');
  const filled = await begin({ name: 'two.pdf', bytes: Buffer.from(named, 'latin1') });
  const [a, total, otherA, otherTotal] = [...filled.form.byField.keys()];
  filled.fill(a!, '5');
  filled.fill(otherA!, '7');
  expect(filled.page()).toEqual({ [a!]: '5', [total!]: '5', [otherA!]: '7', [otherTotal!]: '' });
  expect([a, total, otherA, otherTotal].map((field) => isApart(field!))).toEqual([false, false, true, true]);
});

test('of everything that can only be filled in by a script, a password is not even known', async () => {
  const { pdf } = await form({ a: {}, fixed: { value: 'x', isLocked: true }, secret: { isPassword: true, isLocked: true, value: 'x' }, sum: { scripts: { C: sum('a') } } });
  expect(pdf.aside.map(({ field, isTotal }) => [field, isTotal])).toEqual([['fixed', undefined]]);
  // What asks for one is told of, and not filled in.
  expect(pdf.widgets.map(({ field, kind, isTotal }) => [field, kind, isTotal])).toEqual([['a', 'text', undefined], ['secret', 'password', undefined], ['sum', 'text', true]]);
});
