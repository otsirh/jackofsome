import { expect, test } from 'vitest';
import type { Section } from '../src/compare.ts';
import { roomOnPaper } from '../src/paper.ts';

const section = (kind: Section['kind'], length: number): Section => ({ kind, rows: Array.from({ length }, () => ({ kind: 'same', left: null, right: null })) });

test('paper takes the rows from the first on, until it is full', () => {
  const sections = [section('rows', 3), section('folded', 50), section('rows', 20), section('rows', 5), section('folded', 50)];
  expect(roomOnPaper(sections, 100)).toEqual([3, 50, 20, 5, 50]);
  expect(roomOnPaper(sections, 28)).toEqual([3, 25, 20, 5, 0]);
  expect(roomOnPaper(sections, 10)).toEqual([3, 7, 7, 0, 0]);
  // On the screen there is no paper.
  expect(roomOnPaper(sections, 0)).toEqual([0, 0, 0, 0, 0]);
});
