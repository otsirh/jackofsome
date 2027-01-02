import { expect, test } from 'vitest';
import { any, promise, several, type Next } from '../../../packages/kit/test/promise.ts';
import { compare, compareLarge, type CompareOptions, type Comparison, type Part } from '../src/compare.ts';

const PLAIN: CompareOptions = { ignoreCase: false, ignoreSpaces: false };

/** All the steps at once, and how many there were. */
function inSteps(left: string, right: string, options = PLAIN): { result: Comparison | null; steps: number } {
  const all = compareLarge(left, right, options);
  for (let steps = 1; ; steps++) {
    const { done, value } = all.next();
    if (done) return { result: value, steps };
  }
}
/** As the page sees it: what a row is written out as. */
const written = (result: Comparison | null) => result && { ...result, rows: result.rows.map((row) => JSON.stringify(row)) };

const ENDS = ['\n', '\n', '\n', '\r\n', '\r'];
/** Every line is another one, so there is a single way to match two texts. */
const lineOf = (next: Next, number: number) => `line ${number} took ${next(1000)} ms, Ж${any(next, ['é', 'e\u0301', 'x'])}`;

promise('two large texts are compared like any other two', {
  rounds: 150,
  make: (next) => {
    const lines = Array.from({ length: 1 + next(6000) }, (_, index) => lineOf(next, index) + (next(50) === 0 ? any(next, ENDS) : '\n'));
    const now = [...lines];
    for (let left = next(8); left > 0; left--) {
      const at = next(now.length + 1);
      const how = next(4);
      if (how === 0) now.splice(at, next(30));
      else if (how === 1) now.splice(at, 0, ...several(next, 30, (index) => `new ${left} ${index}\n`));
      else if (how === 2 && now[at]) now[at] = now[at].toUpperCase();
      else if (now[at]) now[at] = now[at].replace(/took/, any(next, ['needed', 'took ', 'to\u200bok', 'tооk']));
    }
    const cut = (text: string) => (next(2) === 0 ? text.replace(/[\r\n]+$/, '') : text);
    return { left: cut(lines.join('')), right: cut(now.join('')), options: { ignoreCase: next(3) === 0, ignoreSpaces: next(3) === 0 } };
  },
  keep: ({ left, right, options }) => {
    expect(written(inSteps(left, right, options).result)).toEqual(written(compare(left, right, options, 60_000)));
  },
});

const log = (count: number, other = new Map<number, string>()) =>
  Array.from({ length: count }, (_, index) => other.get(index) ?? `12:00:${index % 60} worker ${index % 17} took job ${index}\n`).join('');

test('a few differences in a large text are found at once, wherever they are', () => {
  const count = 400_000;
  const [left, right] = [log(count), log(count, new Map([[0, 'first\n'], [200_000, 'new\n12:00:20 worker 12 took job 200000\n'], [count - 1, 'last']]))];
  const began = performance.now();
  const { result, steps } = inSteps(left, right);
  const time = performance.now() - began;
  expect(result).toMatchObject({ changed: 0, added: 3, removed: 2 });
  expect(result!.rows.filter(({ kind }) => kind !== 'same').map(({ left, right }) => [left?.number, right?.number])).toEqual([
    [1, undefined], [undefined, 1], [undefined, 200_001], [count, undefined], [undefined, count + 1],
  ]);
  // The page has its turn in between.
  expect(steps).toBeGreaterThan(4);
  const all = performance.now();
  compare(left, right, PLAIN, 60_000);
  expect(time).toBeLessThan((performance.now() - all) / 2);
});

test('two large texts with the same lines in another order are not compared for ever', () => {
  const lines = log(60_000).split('\n');
  const began = performance.now();
  expect(inSteps(lines.join('\n'), lines.map((_, index) => lines[(index * 7919) % lines.length]!).join('\n')).result).toBeNull();
  expect(performance.now() - began).toBeLessThan(20_000);
});

test('the same text twice, one of them longer, and one that is empty', () => {
  const text = log(30_000);
  expect(inSteps(text, text).result).toMatchObject({ added: 0, removed: 0, changed: 0, inPieces: null });
  expect(inSteps(text, text + log(5000, new Map([[0, 'more\n']]))).result).toMatchObject({ added: 5000, removed: 0, changed: 0 });
  expect(inSteps(text + log(9000).replaceAll('took', 'left'), text).result).toMatchObject({ added: 0, removed: 9000, changed: 0 });
});

const oneLine = (count: number, other: Record<number, string> = {}) =>
  `[${Array.from({ length: count }, (_, id) => other[id] ?? `{"id":${id},"name":"Иван 😀","done":true}`).join()}]`;
/** The first row: its kind, and what is shown on each side of it. */
function firstRow(result: Comparison | null) {
  const { kind, left, right } = result!.rows[0]!;
  return { kind, left: left?.parts ?? [], right: right?.parts ?? [] };
}
const changedIn = (parts: Part[]) => parts.filter(({ changed }) => changed).map(({ text }) => text);
const textOf = (parts: Part[]) => parts.map(({ text }) => text).join('');

test('of two huge lines what is between the first difference and the last one is compared', () => {
  const count = 700_000;
  const { result } = inSteps(oneLine(count), oneLine(count, { 300_000: '{"id":300000,"name":"Иван 😁","done":true}', 300_001: '{"id":300001,"name":"Петър 😀","done":true}' }));
  const { kind, left, right } = firstRow(result);
  expect([kind, result!.rows.length]).toEqual(['changed', 1]);
  expect([changedIn(left), changedIn(right)]).toEqual([['😀', 'Иван'], ['😁', 'Петър']]);
  // A row has some of the text around them, and not all of the file.
  expect(textOf(right)).toMatch(/^….{150,200}"id":300000,"name":"Иван 😁","done":true\},\{"id":300001,"name":"Петър 😀","done":true\}.{150,200}…$/u);
  expect(JSON.stringify(result!.rows).length).toBeLessThan(5000);
});

test('what was only put into a huge line, or into one that has nothing in common with the other, is marked too', () => {
  const text = oneLine(300_000);
  const { right } = firstRow(inSteps(text, text.replace('"id":150000,', '"id":150000,"more":1,')).result);
  expect(changedIn(right).join('')).toContain('more');
  for (const [left, right] of [[text, 'x'.repeat(8_000_000)], [text, text.replaceAll('true', 'false')], [`${text}\nend`, 'end']] as const) {
    const { result } = inSteps(left, right);
    expect(result!.changed + result!.added + result!.removed).toBeGreaterThan(0);
    expect(JSON.stringify(result!.rows).length).toBeLessThan(50_000);
  }
});

test('two huge lines that differ only in capitals are the same if case does not count', () => {
  const text = oneLine(200_000);
  const ignoring = (ignoreCase: boolean) => inSteps(text, text.toUpperCase(), { ignoreCase, ignoreSpaces: false }).result;
  expect([ignoring(true)!.changed, ignoring(false)!.changed]).toEqual([0, 1]);
});

test('a huge line that is the same in both is shown in part', () => {
  const { kind, left } = firstRow(inSteps(`${oneLine(300_000)}\none`, `${oneLine(300_000)}\nother`).result);
  expect(kind).toBe('same');
  expect(textOf(left)).toMatch(/^\[\{"id":0,.{9000,10000}…$/u);
});
