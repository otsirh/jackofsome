import { expect, test } from 'vitest';
import { advance, type History, type HistoryStep } from '../src/useHistory.ts';

const undo = { kind: 'undo' } as const;
const redo = { kind: 'redo' } as const;
/** A history of texts, where every change adds a letter at the end. */
const add = (kind: 'set' | 'replace' | 'insert' | 'rebase', letter: string): HistoryStep<string> => ({ kind, change: (text) => text + letter });
const take = (history: History<string>, ...steps: HistoryStep<string>[]) => steps.reduce(advance<string>, history);
const blank: History<string> = { past: [], present: '', future: [] };

test('undo stops at the start, and redo leads all the way back', () => {
  const made = take(blank, add('set', 'a'), add('set', 'b'), add('set', 'c'));
  const undone = take(made, undo, undo, undo, undo, undo);
  expect(undone).toEqual({ past: [], present: '', future: ['a', 'ab', 'abc'] });
  expect(take(undone, redo, redo, redo, redo, redo)).toEqual(made);
});

test('a new change takes the place of what was undone', () => {
  expect(take(blank, add('set', 'a'), add('set', 'b'), undo, add('set', 'c'))).toEqual({ past: ['', 'a'], present: 'ac', future: [] });
});

test('a whole drag is one step', () => {
  expect(take(blank, add('set', 'a'), add('replace', 'b'), add('replace', 'c'), undo)).toEqual({ past: [], present: '', future: ['abc'] });
});

test('what the work starts from is not a step, so undo stops at it', () => {
  const opened = take(blank, add('rebase', 'a'), add('rebase', 'b'));
  expect(opened).toEqual({ past: [], present: 'ab', future: [] });
  expect(take(opened, add('set', 'x'), undo, undo, undo)).toEqual({ past: [], present: 'ab', future: ['abx'] });
});

test('a part of the start that comes in late is there in every step', () => {
  const late = take(blank, add('rebase', 'a'), add('set', 'x'), add('set', 'y'), undo, add('rebase', 'b'));
  expect(late).toEqual({ past: ['ab'], present: 'axb', future: ['axyb'] });
});

test('what comes in later is a step, and does not take away what can be redone', () => {
  const late = take(blank, add('set', 'x'), add('set', 'y'), undo, add('insert', 'b'));
  expect(late).toEqual({ past: ['', 'x'], present: 'xb', future: ['xyb'] });
  expect(take(late, undo)).toEqual({ past: [''], present: 'x', future: ['xb', 'xyb'] });
});
