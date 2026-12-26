import { afterEach, expect, test, vi } from 'vitest';
import { childPath, parseJson, parseLater, printJson, type JsonNode } from '../src/parse.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function node(source: string): JsonNode {
  const result = parseJson(source);
  if (!result.ok) throw new Error(JSON.stringify(result.problem));
  return result.node;
}

const VALID = [
  '{}', '[]', 'null', 'true', '0', '-0.5e+10', '""', ' [1 , 2,\n3] ',
  '{"име":"Щерьо","списък":[1,{"a":null}],"":false}',
  String.raw`"\u0416\n\"\\\/\ud83d\ude00"`,
  '[[[[]]]]', '{"a":1,"a":2}', '"\u2028"', '{"__proto__":1}',
];
const INVALID = [
  '', ' ', '{', '[1,', '[1,]', '{"a":1,}', "{'a':1}", '{a:1}', '[1 2]', '{"a" 1}', '"abc', '"a\nb"', '"\t"',
  '"\\x"', '"\\u12"', '01', '1.', '.5', '+1', '-', '1e', 'NaN', 'True', 'nul', '{} {}', '// c\n1', '[1]]', '{"a":}', '[,1]', '\u00a01',
];

test.each(VALID)('accepts %j and reads the same value as JSON.parse', (source) => {
  expect(JSON.parse(printJson(node(source), ''))).toEqual(JSON.parse(source));
  expect(printJson(node(source), '  ').replace(/\s/g, '')).toBe(source.replace(/\s/g, ''));
});

test.each(INVALID)('rejects %j, like JSON.parse', (source) => {
  expect(() => JSON.parse(source)).toThrow();
  expect(parseJson(source).ok).toBe(false);
});

test('formats like JSON.stringify', () => {
  const source = '{"a":[1,{"b":[]},{}],"c":"x"}';
  expect(printJson(node(source), '  ')).toBe(JSON.stringify(JSON.parse(source), null, 2));
});

test('numbers and text are kept exactly as written', () => {
  const source = String.raw`[12345678901234567890,1.0,1E5,"\u0416"]`;
  expect(printJson(node(source), '')).toBe(source);
});

test('only as much is written out as is asked for', () => {
  const start = '{"a":[1,{"b":[]},{}],"c":"text","d":[[[2]]],"e":';
  const whole = node(`${start}[3]}`);
  for (const indent of ['  ', '']) {
    const text = printJson(whole, indent);
    for (let most = 0; most <= text.length + 1; most++) expect(printJson(whole, indent, most)).toBe(text.slice(0, most));
  }
  // What comes later is not even looked at, or a large text would take as long as before.
  const later = { get kind(): 'null' { throw new Error('Nobody has asked for this'); }, raw: '' };
  const long = node(`[[[${'1,'.repeat(1000)}1]]]`) as JsonNode & { kind: 'array' };
  long.items.push(later);
  expect(printJson(long, '', 1000)).toBe(`[[[${'1,'.repeat(1000)}`.slice(0, 1000));
});

test.each([
  ['{\n  "a": 1,\n}', 'trailing-comma', 2, 9],
  ['{\n  "a": 1\n  "b": 2\n}', 'missing-comma', 3, 3],
  ['{"a" 1}', 'missing-colon', 1, 6],
  ["{'a': 1}", 'single-quotes', 1, 2],
  ['{„a“: 1}', 'single-quotes', 1, 2],
  ['{a: 1}', 'unquoted-key', 1, 2],
  ['[1, // x\n2]', 'comment', 1, 5],
  ['{"a": "x\n}', 'unclosed-string', 1, 7],
  ['[007]', 'bad-number', 1, 2],
  ['{"a": 1', 'unexpected-end', 1, 8],
  ['{} x', 'extra-content', 1, 4],
  ['["\\q"]', 'bad-escape', 1, 3],
  ['', 'empty', 1, 1],
])('%j is reported as %s at %i:%i', (source, code, line, column) => {
  expect(parseJson(source)).toMatchObject({ ok: false, problem: { code, line, column } });
});

test.each([
  ['\\n', ['\n']],
  ['\\r\\n', ['\r\n']],
  ['\\r', ['\r']],
  ['all of these, mixed', ['\r\n', '\n', '\r']],
])('a mistake is on the same line and column when lines end in %s', (_, ends) => {
  const lines = ['{', '  "a": 1,', '', '  "b": 2,', '\t"c": tru,', '  "d": 4', '}'];
  const source = lines.map((line, index) => line + ends[index % ends.length]).join('');
  expect(parseJson(source)).toEqual({
    ok: false, problem: { code: 'unexpected', offset: source.indexOf('tru'), line: 5, column: 7, found: 't' },
  });
});

test.each([
  ['a letter', 'я'],
  ['a letter with its accent apart', 'и\u0306'],
  ['an emoji', '😀'],
  ['an emoji made of several', '👨‍👩‍👧'],
  ['a flag', '🇧🇬'],
  // Some programs start a new line at these two. In JSON they are letters like any other.
  ['a line separator', '\u2028'],
  ['a paragraph separator', '\u2029'],
])('%s is one column, as it is one step for the cursor', (_, character) => {
  const source = `{"${character}": tru}`;
  expect(parseJson(source)).toMatchObject({ ok: false, problem: { offset: source.indexOf('tru'), line: 1, column: 7 } });
});

test('the column is the same as when every character of the line is looked at', () => {
  const letters = [...'a7 ,©®éßяѝΩλلا漢字かカー、，„“—한가', '\u0085', '\u00ad'];
  const others = [
    // Marks that hang on what is before them.
    '\u0301', '\u0306', '\u0651', '\u20e3', '\u3099', '\uff9e', '\u0e33', '\u093e', '\u200c', '\ufe0f', '\u{1f3fd}',
    // What ties the next one on: a joiner, a virama, a number sign, the first part of a Korean syllable or of a flag.
    '\u200d', '\u094d', '\u0600', '\u0d4e', '\u1112', '\u{1f1e7}',
    // What these tie, and what stands alone.
    'क', 'ष', 'ก', '\u1161', '\u11ab', '❤', '™', '😀', '👩', '\ud83d', '\ude00', '\u200b', '\u2028', '\u2060', '\ufeff',
  ];
  // The same lines on every run.
  let seed = 1;
  const next = (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % below;
  };
  const segmenter = new Intl.Segmenter();
  for (let round = 0; round < 5000; round++) {
    const line = Array.from({ length: next(30) }, () => {
      const kind = next(4) ? letters : others;
      return kind[next(kind.length)];
    }).join('');
    const before = `["${line}" `;
    const column = Array.from(segmenter.segment(before)).length + 1;
    expect(parseJson(`${before}oops]`), JSON.stringify(line)).toMatchObject({ ok: false, problem: { offset: before.length, column } });
  }
});

test('a file that is one long line is not looked at character by character', () => {
  const segment = vi.spyOn(Intl.Segmenter.prototype, 'segment');
  const source = `[${'{"name":"Иван Λάμπρου","city":"القاهرة","名前":"山田，ハナコ","이름":"김민준"},'.repeat(1000)}oops]`;
  expect(parseJson(source)).toMatchObject({ ok: false, problem: { line: 1, column: source.indexOf('oops') + 1 } });
  expect(segment.mock.calls.map(([text]) => text).join('').length).toBeLessThan(200);
});

test('a byte order mark at the start cannot be seen and is not counted', () => {
  expect(parseJson('\ufeff{"a": tru}')).toMatchObject({ ok: false, problem: { offset: 7, line: 1, column: 7 } });
  expect(parseJson('\ufeff{\n"a": tru}')).toMatchObject({ ok: false, problem: { offset: 8, line: 2, column: 6 } });
  expect(parseJson('{"\ufeff": tru}')).toMatchObject({ ok: false, problem: { offset: 6, line: 1, column: 7 } });
});

test('the whole character is found, whatever it is made of', () => {
  for (const character of ['x', '„', 'e\u0301', '😀', '👨‍👩‍👧', '🇧🇬']) {
    expect(parseJson(`{"a": ${character}}`)).toMatchObject({ ok: false, problem: { found: character } });
  }
  expect(parseJson('{"a": ')).toMatchObject({ ok: false, problem: { found: '' } });
});

test('a browser without a Segmenter reads JSON too, and takes a letter and its accent for one', async () => {
  vi.stubGlobal('Intl', Object.create(Intl, { Segmenter: { value: undefined } }));
  vi.resetModules();
  const { parseJson } = await import('../src/parse.ts');
  expect(parseJson('{"a": 1}')).toMatchObject({ ok: true });
  expect(parseJson('{"и\u0306😀": tru}')).toMatchObject({ ok: false, problem: { line: 1, column: 8, found: 't' } });
  expect(parseJson('\u0301')).toMatchObject({ ok: false, problem: { line: 1, column: 1, found: '\u0301' } });
});

test('a text can wait to be parsed until somebody asks what is in it, and is parsed only once', () => {
  // The place of a mistake is not found without it.
  const segment = vi.spyOn(Intl.Segmenter.prototype, 'segment');
  const later = parseLater('[tru]');
  expect(segment).not.toHaveBeenCalled();
  expect(later.parsed()).toEqual(parseJson('[tru]'));
  expect(later.parsed()).toBe(later.parsed());
});

test('repeated keys are noticed', () => {
  expect(parseJson('{"a":1,"b":{"a":2},"a":3}')).toMatchObject({ ok: true, duplicateKeys: ['a'] });
});

test('extreme nesting is refused instead of crashing', () => {
  expect(parseJson('['.repeat(100_000))).toMatchObject({ ok: false, problem: { code: 'too-deep' } });
});

test('paths can be pasted into code', () => {
  expect(childPath(childPath(childPath('', 'users'), 0), 'first name')).toBe('users[0]["first name"]');
  expect(childPath('a', 'име')).toBe('a.име');
});
