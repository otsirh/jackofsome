import { afterEach, expect, test, vi } from 'vitest';
import { filesOf, read, ROOT } from './code.ts';

// An expression such as /\s+$/ goes on to the end of a row of spaces, finds something else there, and begins again one space
// further on. At a thousand of them nobody notices. At fifty thousand, such as a log or a damaged file may have, it holds the
// page up for seconds, and some of these run at every key. `(?<!\s)\s+$` begins only where the row does.

afterEach(() => void vi.unstubAllGlobals());

const CODE = filesOf('{apps,packages,tools}/*/src/**/*.{ts,tsx}', ['packages/e2e/**', '**/locales/**']);
const AREAS = [...new Set(CODE.map((file) => file.split('/').slice(0, 2).join('/')))];

/** An expression as it is written in the code. Before a division there is something else. */
const WRITTEN = /(?<=(?:^|[(,=:[!&|?{};>]|\breturn|\bcase)\s*)\/(?![/*])((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[\n])+)\/([dgimsuyv]*)/gm;

function writtenIn(file: string): RegExp[] {
  return Array.from(read(file).matchAll(WRITTEN), ([, source, flags]) => {
    try {
      return new RegExp(source!, flags);
    } catch {
      return [];
    }
  }).flat();
}

/** What may be there many times in a row, in a text or in a file. */
const AGAIN = [
  ...' \t\n\r\u00a0\u200b\u00ad\ufeffaAz09.,-_/\\()<>[]{}"\'%#:;=+*&?!|~\ufffd\u0301\ud83d一אب😀',
  'a ', '0 ', ' \n', '\r\n', '\\(', '\\\\', '\\u', '<?', '<!--', '<a ', '</', '<<', '0.', '.0', '-0', '1 0 R ', '/A ', ' \ufffd', 'a\u0301', '. ', 'a.', 'a-', 'aA', 'a0', '""', '","',
  '[[', '{"', 'a=', 'a="', 'url(', 'this', '()', 'f(', '/*',
];
/** What comes before it and after. Nearly always the end is what does not fit. */
const AROUND = [['x', 'y'], ['', ''], ['', '\0']];

const LONG = 6000;

/** In milliseconds. The best of three: the first time it is also compiled, and the computer may have something else to do. */
function timeFor(pattern: RegExp, text: string, times = 3): number {
  return Math.min(...Array.from({ length: times }, () => {
    pattern.lastIndex = 0;
    const start = performance.now();
    text.replace(pattern, '');
    return performance.now() - start;
  }));
}

/** Whether it takes far more than four times as long for four times as much. */
function isSlow(pattern: RegExp, of: (count: number) => string): boolean {
  // Some would not come to an end with a long text at all.
  for (const count of [25, 600]) if (timeFor(pattern, of(count), 1) > 50 && timeFor(pattern, of(count)) > 50) return true;
  return timeFor(pattern, of(LONG), 1) > 8 && timeFor(pattern, of(4 * LONG)) > 8 * timeFor(pattern, of(LONG));
}

const slowOnes = (patterns: RegExp[]) => patterns.flatMap((pattern) => {
  const long = AGAIN.find((piece) => AROUND.some(([before, after]) => isSlow(pattern, (count) => before + piece.repeat(count) + after)));
  return long === undefined ? [] : [`${String(pattern)} with many ${JSON.stringify(long)} in a row`];
});

test.each(AREAS)('no expression goes over a long row of the same again and again: %s', (area) => {
  const patterns = CODE.filter((file) => file.startsWith(`${area}/`)).flatMap(writtenIn);
  expect(slowOnes([...new Map(patterns.map((pattern) => [String(pattern), pattern])).values()])).toEqual([]);
});

test('nor does one that is put together from several pieces', async () => {
  const files = CODE.filter((file) => file.endsWith('.ts') && read(file).includes('new RegExp('));
  expect(files.length).toBeGreaterThan(10);
  const load = () => Promise.all(files.map((file) => import(/* @vite-ignore */ `${ROOT}/${file}`)));
  // The first time the packages that they need are loaded as well, and nobody asks here what those do.
  await load();
  vi.resetModules();
  const made = new Map<string, RegExp>();
  vi.stubGlobal('RegExp', new Proxy(RegExp, {
    construct(target, [source, flags]: [string, string]) {
      const pattern = new target(source, flags);
      made.set(String(pattern), pattern);
      return pattern;
    },
  }));
  await load();
  vi.unstubAllGlobals();
  expect(made.size).toBeGreaterThan(30);
  expect(slowOnes([...made.values()])).toEqual([]);
});

test('one that does is found, and one that only takes long is not', () => {
  expect(slowOnes([/ +$/, /(?<! ) +$/, /^(a+)+$/, /\((?:[^)]){0,200}\)/g])).toEqual([
    '/ +$/ with many " " in a row',
    '/^(a+)+$/ with many "a" in a row',
  ]);
});
