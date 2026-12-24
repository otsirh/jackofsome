import { expect, test } from 'vitest';
import { compare, fold, type Line } from '../src/compare.ts';

const exact = { ignoreCase: false, ignoreSpaces: false };
const text = (line: Line | null) => line?.parts.map((part) => part.text).join('');
const marked = (line: Line | null) => line?.parts.filter((part) => part.changed).map((part) => part.text);
const kinds = (left: string, right: string, options = exact) => compare(left, right, options)!.rows.map((row) => row.kind);

test('only the changed Cyrillic word is marked, not its letters', () => {
  const { rows } = compare('Срокът е 14 дни от подписване', 'Срокът е 30 дни от получаване', exact)!;
  expect(rows).toHaveLength(1);
  expect(marked(rows[0]!.left)).toEqual(['14', 'подписване']);
  expect(marked(rows[0]!.right)).toEqual(['30', 'получаване']);
});

test('an edited line is matched with its old version even when lines are inserted before it', () => {
  const { rows } = compare('a\nцената е 100 лева\nb', 'a\nсъвсем нов ред\nоще нещо друго\nцената е 120 лева\nb', exact)!;
  expect(rows.map((row) => row.kind)).toEqual(['same', 'added', 'added', 'changed', 'same']);
  expect(rows[3]).toMatchObject({ left: { number: 2 }, right: { number: 4 } });
});

test('unrelated lines are a removal and an addition', () => {
  expect(kinds('ябълки и круши', 'x = compute(42)')).toEqual(['removed', 'added']);
});

test('nothing is lost: each side rebuilds its text', () => {
  const left = 'едно\nдве\n\nтри четири\nпет\nшест';
  const right = 'две\nдве и половина\n\nтри пет\nседем\nшест\n\n';
  const { rows } = compare(left, right, exact)!;
  expect(rows.flatMap((row) => (row.left ? [text(row.left)] : [])).join('\n')).toBe(left);
  expect(rows.flatMap((row) => (row.right ? [text(row.right)] : [])).join('\n') + '\n').toBe(right);
  expect(rows.flatMap((row) => row.left?.number ?? [])).toEqual([1, 2, 3, 4, 5, 6]);
});

test('case and spaces can be ignored', () => {
  expect(kinds('Здравей  Свят ', 'здравей свят')).not.toEqual(['same']);
  expect(kinds('Здравей  Свят ', 'здравей свят', { ignoreCase: true, ignoreSpaces: true })).toEqual(['same']);
});

test('line endings do not count as differences', () => {
  expect(kinds('a\r\nb\r\n', 'a\nb')).toEqual(['same', 'same']);
  expect(kinds('', '')).toEqual([]);
  expect(kinds('', 'a')).toEqual(['added']);
});

test('long unchanged stretches fold, with context kept around the change', () => {
  const lines = Array.from({ length: 40 }, (_, index) => `line ${index}`);
  const changed = lines.with(20, 'нещо друго');
  const sections = fold(compare(lines.join('\n'), changed.join('\n'), exact)!.rows);
  expect(sections.map((section) => [section.kind, section.rows.length])).toEqual([
    ['folded', 17], ['rows', 3], ['rows', 2], ['rows', 3], ['folded', 16],
  ]);
});

test('large files stay fast, and hopeless ones give up', () => {
  const lines = Array.from({ length: 20_000 }, (_, index) => `ред ${index}`);
  const start = performance.now();
  expect(compare(lines.join('\n'), lines.with(9000, 'x').join('\n'), exact)!.rows.length).toBeGreaterThanOrEqual(20_000);
  expect(performance.now() - start).toBeLessThan(1500);
  const shuffled = lines.map((_, index) => lines[(index * 7919) % lines.length]!);
  expect(compare(lines.join('\n'), shuffled.join('\n'), exact, 50)).toBeNull();
});
