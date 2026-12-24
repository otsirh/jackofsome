import { expect, test } from 'vitest';
import { childPath, parseJson, printJson, type JsonNode } from '../src/parse.ts';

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
