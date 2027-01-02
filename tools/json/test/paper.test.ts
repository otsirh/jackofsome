import { expect, test, vi } from 'vitest';
import { noteOpen, shareOut } from '../src/paper.ts';
import { JsonGroup, parseJson, type JsonNode } from '../src/parse.ts';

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
  const [one, other] = (list as JsonGroup).first(2).map(({ value }) => value as JsonGroup);
  noteOpen(one!.first(2)[1]!.value, true);
  noteOpen(other!, false);
  expect(shareOut(list, 0, 100)).toEqual([4, 1]);
});

test('no more of a very long list is looked at than fits', () => {
  const list = parse(Array.from({ length: 100 }, () => [1, 2, 3]));
  const first = vi.spyOn(JsonGroup.prototype, 'first');
  expect(shareOut(list, 0, 20)).toEqual([4, 4, 4, 4, 3]);
  expect(Math.max(...first.mock.calls.map(([most]) => most))).toBe(5);
  first.mockRestore();
});
