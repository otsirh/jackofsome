import { expect, test } from 'vitest';
import { olderFirst } from '../src/order.ts';

const MORNING = Date.UTC(2026, 0, 1, 8);
const EVENING = Date.UTC(2026, 0, 1, 20);
const file = (name: string, lastModified = MORNING) => new File([], name, { lastModified });
const order = (...files: File[]) => olderFirst(files).map(({ name }) => name);

test.each([
  ['contract v1.txt', 'contract v2.txt'],
  ['v9.yaml', 'v10.yaml'],
  ['v1.9.yaml', 'v2.0.yaml'],
  ['notes (1).txt', 'notes (2).txt'],
  ['2024-05-31.log', '2024-06-01.log'],
  ['export 20240531.csv', 'export 20240601.csv'],
  ['2024-05-31 23.59.59.log', '2024-06-01 00.00.01.log'],
  ['old.txt', 'new.txt'],
  ['Contract_OLD.txt', 'Contract.txt'],
  ['before.json', 'after.json'],
  ['settings.ini.bak', 'settings.ini'],
  ['original.md', 'final.md'],
])('%s is older than %s, whatever the files’ dates say', (older, newer) => {
  expect(order(file(older, EVENING), file(newer, MORNING))).toEqual([older, newer]);
  expect(order(file(newer, MORNING), file(older, EVENING))).toEqual([older, newer]);
});

test.each([
  ['a.txt', 'b.txt'],
  ['Договор.txt', 'Договор (нов).txt'],
  ['report.txt', 'report 2.txt'],
  ['Notes.txt', 'notes.TXT'],
  // The fifth of January and the third of February, or the first of May and the second of March.
  ['05.01.2024.txt', '03.02.2024.txt'],
  ['golden.txt', 'newsletter.txt'],
  ['old 1.txt', 'old 2 old.txt'],
])('the names %s and %s say nothing, so the dates of change decide', (one, other) => {
  expect(order(file(one, EVENING), file(other, MORNING))).toEqual([other, one]);
  expect(order(file(one, MORNING), file(other, EVENING))).toEqual([one, other]);
});

test('without any sign the files stay in the order they came in', () => {
  expect(order(file('b.txt'), file('a.txt'))).toEqual(['b.txt', 'a.txt']);
  expect(order(file('a.txt'), file('a.txt'))).toEqual(['a.txt', 'a.txt']);
});

test('one file, or none, needs no order', () => {
  expect(order(file('new.txt'))).toEqual(['new.txt']);
  expect(order()).toEqual([]);
});
