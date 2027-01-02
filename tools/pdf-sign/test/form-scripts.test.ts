import { readFile } from 'node:fs/promises';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test, vi } from 'vitest';
import type { TestFile } from '../../../packages/e2e/src/files.ts';
import { invoice, scriptedForm, type ScriptedField } from '../../../packages/e2e/src/samples/scriptedForm.ts';
import { runForm, type Answer, type ScriptValue } from '../src/engine/form-scripts.ts';
import { otherReadings } from '../src/engine/numbers.ts';
import { openPdf } from '../src/engine/open.ts';
import { describe as told } from '../src/engine/run-form.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
const fetched: string[] = [];
vi.stubGlobal('fetch', async (url: string | URL) => {
  fetched.push(String(url).split('/').at(-1)!);
  return new Response(new Uint8Array(await readFile(new URL(url))), { headers: { 'Content-Type': 'application/wasm' } });
});
const PROGRAMS = new URL('../../../node_modules/pdfjs-dist/wasm/', import.meta.url).href;

/** What a field shows, with the value behind it if that is another one. */
const inWords = ({ said, refused, failed }: Answer) => ({
  ...Object.fromEntries([...said].map(([name, { value, look }]) => [name, look === undefined ? value : `${look} (${String(value)})`])),
  ...(refused.length > 0 && { refused }), ...(failed.length > 0 && { failed }),
});

/** Opens a form. What is filled in there later is given by name, and stays. */
async function opened(file: TestFile) {
  const pdf = await openPdf(new File([new Uint8Array(file.bytes)], file.name));
  const form = await told(pdf, 'en');
  const { opened, ask } = await runForm(form, PROGRAMS);
  const values = new Map<string, ScriptValue>();
  return {
    opened: inWords(opened),
    fill(name: string, value: ScriptValue | boolean, place = 0) {
      const { id, type } = form.fields.get(name)!.filter(({ type }) => type !== '')[place]!;
      values.set(name, type === 'checkbox' ? (value ? 'Yes' : 'Off') : value as ScriptValue);
      const answer = ask({ values, deeds: [{ id, value }] });
      if (answer.refused.includes(name)) values.set(name, '');
      for (const [field, { value }] of answer.said) values.set(field, value);
      return inWords(answer);
    },
  };
}
const form = (fields: Record<string, ScriptedField>, document?: string) => opened(scriptedForm('form.pdf', fields, { document }));
const total = (C: string, more = {}): ScriptedField => ({ isLocked: true, scripts: { C, ...more } });
const all = 'new Array("a", "b", "c")';

test('a form adds up, multiplies, and finds the average, the least and the greatest, and an empty field counts as nothing', async () => {
  const { opened, fill } = await form({
    a: { value: '4' }, b: { value: '6' }, c: {},
    ...Object.fromEntries(['SUM', 'PRD', 'AVG', 'MIN', 'MAX'].map((what) => [what, total(`AFSimple_Calculate("${what}", ${all});`)])),
  });
  expect(opened).toEqual({});
  expect(fill('b', '7')).toEqual({ b: '7', SUM: '11', PRD: '0', AVG: '3.666667', MIN: '0', MAX: '7' });
  expect(fill('c', '1.5')).toEqual({ c: '1.5', SUM: '12.5', PRD: '42', AVG: '4.166667', MIN: '1.5', MAX: '7' });
  expect(fill('a', '')).toEqual({ a: '', SUM: '8.5', PRD: '0', AVG: '2.833333', MIN: '0', MAX: '7' });
});

test('the totals come one after the other in the order that the form has for them, each in its own way of writing', async () => {
  const { fill } = await opened(invoice());
  expect(fill('quantity', '2')).toEqual({ quantity: '2', amount: '0.00 (0)', amount2: '0.00 (0)', total: '0.00 (0)', vat: '0.00 (0)', all: '0.00 (0)' });
  expect(fill('price', '1234.5')).toEqual({
    price: '1,234.50 (1234.5)', amount: '2,469.00 (2469)', amount2: '0.00 (0)', total: '2,469.00 (2469)', vat: '493.80 (493.8)', all: '2,962.80 (2962.8)',
  });
});

test('what was filled in before counts, in the file and since then', async () => {
  const { fill } = await opened(invoice('invoice.pdf', { quantity: '3', price: '10' }));
  expect(fill('quantity2', '1')).toMatchObject({ amount: '30.00 (30)', total: '30.00 (30)' });
  expect(fill('price2', '5')).toMatchObject({ amount: '30.00 (30)', amount2: '5.00 (5)', total: '35.00 (35)' });
});

test('a form can have scripts of its own, and functions in the document that they call', async () => {
  const { fill } = await form({
    hours: {}, pay: total('event.value = payFor(getField("hours").value);'), late: total('if (getField("hours").value > 40) event.value = "yes"; else event.value = "";'),
  }, 'var RATE = 12; function payFor(hours) { return hours * RATE; }');
  expect(fill('hours', '41')).toEqual({ hours: '41', pay: '492', late: 'yes' });
  expect(fill('hours', '2')).toEqual({ hours: '2', pay: '24', late: '' });
});

test('numbers, percents, dates and the like look the way the form has for them', async () => {
  const { fill } = await form({
    money: { scripts: { K: 'AFNumber_Keystroke(2, 2, 0, 0, " EUR", false);', F: 'AFNumber_Format(2, 2, 0, 0, " EUR", false);' } },
    share: { scripts: { K: 'AFPercent_Keystroke(1, 0);', F: 'AFPercent_Format(1, 0);' } },
    day: { scripts: { K: 'AFDate_KeystrokeEx("dd.mm.yyyy");', F: 'AFDate_FormatEx("dd.mm.yyyy");' } },
    phone: { scripts: { K: 'AFSpecial_Keystroke(2);', F: 'AFSpecial_Format(2);' } },
    shout: { scripts: { F: 'event.value = event.value.toUpperCase();' } },
  });
  expect(fill('money', '1234,5')).toEqual({ money: '1.234,50 EUR (1234,5)' });
  expect(fill('share', '0.256')).toEqual({ share: '25.6% (0.256)' });
  expect(fill('share', '')).toEqual({ share: '' });
  expect(fill('day', '1.2.2027')).toEqual({ day: '01.02.2027 (1.2.2027)' });
  expect(fill('phone', '5551234567')).toEqual({ phone: '(555) 123-4567 (5551234567)' });
  expect(fill('shout', 'help')).toEqual({ shout: 'HELP (help)' });
});

test('what a field does not take counts for nothing, whichever script says so', async () => {
  const { fill } = await form({
    price: { scripts: { K: 'AFNumber_Keystroke(2, 0, 0, 0, "", true);', F: 'AFNumber_Format(2, 0, 0, 0, "", true);' } },
    share: { scripts: { V: 'AFRange_Validate(true, 0, true, 100);' } },
    day: { scripts: { K: 'AFDate_KeystrokeEx("dd.mm.yyyy");', F: 'AFDate_FormatEx("dd.mm.yyyy");' } },
    emptied: { scripts: { V: 'if (event.value > 9) { app.alert("Too much"); event.value = ""; }' } },
    sum: total('AFSimple_Calculate("SUM", new Array("price", "share", "emptied"));'),
  });
  expect(fill('price', '5')).toEqual({ price: '5.00 (5)', sum: '5' });
  expect(fill('price', 'five')).toEqual({ sum: '0', refused: ['price'] });
  expect(fill('share', '101')).toEqual({ sum: '0', refused: ['share'] });
  expect(fill('share', '7')).toEqual({ share: '7', sum: '7' });
  expect(fill('day', 'tomorrow')).toEqual({ sum: '7', refused: ['day'] });
  expect(fill('emptied', '10')).toEqual({ sum: '7', refused: ['emptied'] });
});

test('the form says which way to write a number it takes', async () => {
  const number = (style: number): ScriptedField => ({ scripts: { K: `AFNumber_Keystroke(2, ${style}, 0, 0, "", true);`, F: `AFNumber_Format(2, ${style}, 0, 0, "", true);` } });
  const { fill } = await form({ point: number(0), comma: number(2) });
  expect(fill('point', '1,234.50')).toEqual({ point: '1,234.50 (1234.50)' });
  expect(fill('point', '12,5')).toEqual({ point: '12.50 (12.5)' });
  expect(fill('comma', '1.234,50')).toEqual({ comma: '1.234,50 (1234,50)' });
  expect(fill('comma', '12.5')).toEqual({ comma: '12,50 (12,5)' });
});

test('what was typed stays as it was typed, also where the engine has made a number of it', async () => {
  const { fill } = await form({ plain: {}, number: { scripts: { K: 'AFNumber_Keystroke(0, 0, 0, 0, "", true);', F: 'AFNumber_Format(0, 1, 0, 0, "", true);' } }, sum: total('AFSimple_Calculate("SUM", new Array("plain"));') });
  for (const typed of ['00359888', '12345678901234567890', '1e3', '0x10', ' 5 ', '1/2']) expect(fill('plain', typed)).toMatchObject({ plain: typed });
  expect(fill('number', '007')).toEqual({ number: '7 (007)', sum: '1' });
  expect(fill('number', '12345678901234567890')).toMatchObject({ number: expect.stringContaining('(12345678901234567890)') });
});

test('other ways to write a number are found only for a number', () => {
  expect(otherReadings('1,234,567.5')).toEqual(['1234567.5', '1234567,5']);
  expect(otherReadings('1 234,50')).toEqual(['1234,50', '1234.50']);
  expect(otherReadings(' 12 ')).toEqual(['12']);
  expect(otherReadings('1.234.567')).toEqual(['1234567']);
  expect(['12', '1,23,4', 'about 5', '12-34', ''].map(otherReadings)).toEqual([[], [], [], [], []]);
});

test('a total whose script fails stays as it is and is named, and the others are worked out', async () => {
  const { fill } = await form({ a: {}, broken: { ...total('event.value = nothing.at.all;'), value: '8' }, sum: total('AFSimple_Calculate("SUM", new Array("a", "broken"));') });
  expect(fill('a', '1')).toMatchObject({ a: '1', sum: '9', failed: ['broken'] });
});

test('a script gets no dialog, no address, no later and nothing from around it', async () => {
  const asks = `app.alert("Pay now"); app.response("Your password?"); app.launchURL("https://example.com/", true); this.getURL("https://example.com/");
    this.submitForm("https://example.com/"); this.print(); app.setTimeOut("getField('a').value = 'later';", 1); app.mailMsg(true, "a@example.com");`;
  const { opened, fill } = await form({
    a: { scripts: { Bl: asks, K: asks, V: asks } },
    seen: total('event.value = ["window", "fetch", "self", "process", "require", "XMLHttpRequest", "WebSocket", "document", "postMessage"].filter(function (name) { return typeof globalThis[name] !== "undefined"; }).join() || "nothing";'),
  }, asks);
  fetched.length = 0;
  expect(opened).toEqual({});
  expect(fill('a', '1')).toEqual({ a: '1', seen: 'nothing' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(fetched).toEqual([]);
});

test('no script learns or changes what is in a field for a password, also where only the last of its places says that it is one', async () => {
  for (const isPassword of [true, 'last'] as const) {
    const secret = { isPassword, value: 'hunter2', places: 2 };
    const script = 'const secret = this.getField("secret"); event.value = "It is " + secret.value; secret.value = "mine";';
    const { fill } = await form({ a: {}, secret, copy: total(script) });
    expect([isPassword, fill('a', '1')]).toEqual([isPassword, { a: '1', copy: 'It is ' }]);
  }
});

test('a box, a round button and a list take part in the totals', async () => {
  const fee = (name: string, value: string, more = '') => `getField("fee").value = ${name} === ${value} ? 10 : 0;${more}`;
  const { fill } = await form({
    gift: { on: 'Yes', scripts: { U: fee('event.target.value', '"Yes"') } }, fee: {}, size: { options: ['1', '2', '5'] },
    sum: total('AFSimple_Calculate("SUM", new Array("fee", "size"));'),
  });
  expect(fill('gift', true)).toMatchObject({ fee: '10', sum: '10' });
  expect(fill('size', '5')).toMatchObject({ size: '5', sum: '15' });
  // The list takes what is not in it too.
  expect(fill('size', '7')).toMatchObject({ size: '7', sum: '17' });
  expect(fill('gift', false)).toMatchObject({ fee: '0', sum: '7' });
});

test('what a script puts into another field is written the way of that field, and counts', async () => {
  const { fill } = await form({
    code: { scripts: { V: 'getField("price").value = event.value === "A" ? 1234.5 : 0;' } },
    price: { scripts: { K: 'AFNumber_Keystroke(2, 0, 0, 0, "", true);', F: 'AFNumber_Format(2, 0, 0, 0, "", true);' } },
    sum: total('AFSimple_Calculate("SUM", new Array("price"));'),
  });
  expect(fill('code', 'A')).toEqual({ code: 'A', price: '1,234.50 (1234.5)', sum: '1234.5' });
});

test('a total that is written over stays so until something else is filled in', async () => {
  const { fill } = await form({ a: {}, sum: { scripts: { C: 'AFSimple_Calculate("SUM", new Array("a"));' } }, twice: total('event.value = 2 * getField("sum").value;') });
  expect(fill('a', '2')).toEqual({ a: '2', sum: '2', twice: '4' });
  expect(fill('sum', '50')).toEqual({ sum: '50', twice: '100' });
  expect(fill('a', '3')).toEqual({ a: '3', sum: '3', twice: '6' });
});

test('what a form fills in by itself when it is opened is told, with all that comes of it', async () => {
  const { opened } = await form({ number: {}, twice: total('event.value = 2 * getField("number").value;') }, 'getField("number").value = 21;');
  expect(opened).toEqual({ number: '21', twice: '42' });
});

test('where a script has counted with what is no number, nothing is shown', async () => {
  const { fill } = await form({ a: {}, b: {}, sum: total('event.value = parseInt(getField("a").value) + parseInt(getField("b").value);') });
  expect(fill('a', '2')).toEqual({ a: '2', sum: '' });
  expect(fill('b', '3')).toEqual({ b: '3', sum: '5' });
});

test('a script that wants all of the memory gets a part of it, and fails', async () => {
  const { fill } = await form({ a: {}, sum: total('var all = []; for (;;) all.push(new ArrayBuffer(1e7));') });
  const before = process.memoryUsage().rss;
  expect(fill('a', '1')).toMatchObject({ a: '1', failed: ['sum'] });
  expect((process.memoryUsage().rss - before) / 2 ** 20).toBeLessThan(400);
});

test('a script that writes more than a page could show is taken for broken', async () => {
  const { fill } = await form({ a: {}, sum: total('event.value = new Array(1e6).join("x");') });
  expect(() => fill('a', '1')).toThrow('The scripts of this form write too much');
  const other = await form({ a: {}, sum: total('event.value = 1;', { F: 'event.value = new Array(1e6).join("x");' }) });
  expect(() => other.fill('a', '1')).toThrow('The scripts of this form write too much');
});

test('an hour for a script is an hour where the person is', async () => {
  const { fill } = await form({ a: {}, now: total('var day = new Date(2027, 6, 2, 3, 4); event.value = day.getTime() + " " + util.printd("dd.mm.yyyy HH:MM", day);') });
  expect(fill('a', '1')).toMatchObject({ now: `${new Date(2027, 6, 2, 3, 4).getTime()} 02.07.2027 03:04` });
});
