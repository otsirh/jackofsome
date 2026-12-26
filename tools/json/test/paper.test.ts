import { expect, test } from 'vitest';
import { noteOpen, shareOut } from '../src/paper.ts';
import { parseJson, type JsonNode } from '../src/parse.ts';

function parse(value: unknown): JsonNode {
  const result = parseJson(JSON.stringify(value));
  if (!result.ok) throw new Error(result.problem.code);
  return result.node;
}
const point = { x: 1, y: { exactly: 2 } };

test('a row on paper is for the value itself, and the rest is shared out among what is in it, until there is none left', () => {
  const list = parse([point, 'a', point, point]);
  // A point takes three rows: itself, x and y. What is in y is folded, as it is on the screen at first.
  expect(shareOut(list, 0, 100)).toEqual([3, 1, 3, 3]);
  expect(shareOut(list, 0, 11)).toEqual([3, 1, 3, 3]);
  expect(shareOut(list, 0, 7)).toEqual([3, 1, 2]);
  expect(shareOut(list, 0, 1)).toEqual([]);
  // On the screen nothing has to be shared out.
  expect(shareOut(list, 0, 0)).toEqual([]);
  expect(shareOut(parse('text'), 0, 100)).toEqual([]);
});

test('what somebody opened takes its rows on paper, and what they closed takes one', () => {
  const list = parse([point, point]);
  if (list.kind !== 'array' || list.items[0]!.kind !== 'object') throw new Error('Not what was written');
  noteOpen(list.items[0]!.entries[1]!.value, true);
  noteOpen(list.items[1]!, false);
  expect(shareOut(list, 0, 100)).toEqual([4, 1]);
});

test('no more of a very long list is looked at than fits', () => {
  const list = parse(Array.from({ length: 100 }, () => [1, 2, 3]));
  if (list.kind !== 'array') throw new Error('Not what was written');
  Object.defineProperty(list.items, 5, { get: () => { throw new Error('Nobody needs this one'); } });
  expect(shareOut(list, 0, 20)).toEqual([4, 4, 4, 4, 3]);
});
