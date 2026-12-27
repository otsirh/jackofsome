import { expect, test } from 'vitest';
import { parseJson, type JsonNode } from '../src/parse.ts';
import { select } from '../src/selection.ts';

function parse(source: string): JsonNode {
  const result = parseJson(source);
  if (!result.ok) throw new Error(result.problem.code);
  return result.node;
}

test('a row has the value in it and the path that leads there', () => {
  const root = parse('{"list": [1, {"مبلغ": -12.5}], "first name": "Ivan"}');
  expect(select(root, [])).toMatchObject({ node: root, path: '' });
  expect(select(root, [0, 1, 0])).toMatchObject({ node: { raw: '-12.5' }, path: 'list[1].مبلغ' });
  expect(select(root, [1])).toMatchObject({ node: { value: 'Ivan' }, path: '["first name"]' });
});

test('to a key that comes again later in the same object no path leads, and none to what is in it', () => {
  const root = parse('{"a": {"x": 1}, "b": [{"a": 2, "": 3, "": 4}], "a": {"x": 5, "x": 6}, "a": {"x": 7}}');
  const rows: [way: number[], value: string, path: string | null, repeated?: string][] = [
    [[0, 0], '1', null, 'a'],
    // The same key in another object is no other one, and the last of two is the one that a program finds.
    [[1, 0, 0], '2', 'b[0].a'],
    [[1, 0, 1], '3', null, ''],
    [[1, 0, 2], '4', 'b[0][""]'],
    // Of two on the way the outer one is named: without the inner one there would be no path either.
    [[2, 0], '5', null, 'a'],
    [[3, 0], '7', 'a.x'],
  ];
  for (const [way, raw, path, repeated] of rows) expect(select(root, way), raw).toMatchObject({ node: { raw }, path, repeated });
  // The same key, written in two ways.
  expect(select(parse(String.raw`{"a": 1, "\u0061": 2}`), [0])).toMatchObject({ path: null, repeated: 'a' });
});

test('no two rows are at the same place, also where they have the same path or none', () => {
  const root = parse('{"a": [1, 2], "a": [3, 4]}');
  const ways = [[], [0], [0, 0], [0, 1], [1], [1, 0], [1, 1]];
  expect(new Set(ways.map((way) => select(root, way).place)).size).toBe(ways.length);
});
