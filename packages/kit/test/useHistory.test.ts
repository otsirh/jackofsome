import { describe, expect, test } from 'vitest';
import { advance, hasUnsavedWork, type History, type HistoryStep } from '../src/useHistory.ts';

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

test('a step that leads back to where it began is none', () => {
  const back: HistoryStep<string> = { kind: 'replace', change: () => 'a' };
  expect(take(blank, add('set', 'a'), add('set', 'b'), add('replace', 'c'), back)).toEqual({ past: [''], present: 'a', future: [] });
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

test('what comes of a step later on belongs to it and to all that came after it, wherever undo has been since', () => {
  const amend = (from: string): HistoryStep<string> => ({ kind: 'amend', from, change: (text) => `${text}!` });
  const made = take(blank, add('set', 'a'), add('set', 'b'), add('set', 'c'));
  expect(take(made, amend('ab'))).toEqual({ past: ['', 'a', 'ab!'], present: 'abc!', future: [] });
  expect(take(made, undo, undo, undo, amend('ab'))).toEqual({ past: [], present: '', future: ['a', 'ab!', 'abc!'] });
  // Somebody has taken that step back and done something else.
  const other = take(made, undo, undo, add('set', 'x'));
  expect(take(other, amend('ab'))).toEqual(other);
});

describe('leaving', () => {
  /**
   * Whether it is asked about, after these steps from the opening on: a letter is a change, "clear" takes everything away
   * by hand, and "file" is when the last one was asked for. As in the tools, the same again is still another state.
   */
  const isAsked = (steps: string): boolean => {
    let now: History<string[]> = { past: [], present: [], future: [] };
    let saved = now;
    for (const step of steps.split(' ').filter(Boolean)) {
      if (step === 'file') saved = now;
      else if (step === 'undo' || step === 'redo') now = advance(now, { kind: step });
      else now = advance(now, { kind: 'set', change: (made) => (step === 'clear' ? [] : [...made, step]) });
    }
    return hasUnsavedWork(now, saved, (made) => made.length === 0);
  };
  const expectAsked = (asked: boolean, ...histories: string[]) => {
    for (const steps of histories) expect(isAsked(steps), steps).toBe(asked);
  };

  test('asks nothing as long as nothing has been done', () => {
    expectAsked(false, '', 'clear', 'file');
  });

  test('asks about what is on the screen, and about what redo or undo would bring back to an empty one', () => {
    expectAsked(true, 'a', 'a b undo', 'a undo', 'a b c undo undo undo', 'a clear', 'a clear undo undo');
  });

  test('asks nothing about what is in the last file, also when none of it is on the screen any more', () => {
    expectAsked(false, 'a b file', 'a b file undo redo', 'a b file undo undo', 'a b file clear', 'a b file clear undo');
  });

  test('asks about what is not in the last file, however it came about', () => {
    expectAsked(true, 'a file b', 'a file b undo', 'a file clear b', 'a file b clear', 'a file b undo undo', 'a file undo b undo');
    // Less than there is in the file is a decision too, and may be why there should be another one.
    expectAsked(true, 'a b file undo', 'a b file undo undo redo', 'a file b file undo');
  });

  test('asks nothing about what was taken back before the file was made', () => {
    expectAsked(false, 'a b undo file', 'a b undo file undo', 'a b undo file redo undo', 'a undo file');
    // Taken up again, it counts.
    expectAsked(true, 'a b undo file redo', 'a undo file redo');
  });

  test('goes by what comes of the work, where that can be told', () => {
    // A text that is still being typed is another object every time that somebody looks, and is in the file all the same.
    const isBlank = (made: string[]) => made.length === 0;
    const isSame = (one: string[], other: string[]) => one.join() === other.join();
    const isAskedNow = (now: History<string[]>, saved: History<string[]>) => hasUnsavedWork(now, saved, isBlank, isSame);
    const typing: History<string[]> = { past: [], present: ['a'], future: [] };
    const done: History<string[]> = { past: [[]], present: ['a'], future: [] };
    expect(isAskedNow({ ...typing }, typing)).toBe(false);
    expect(isAskedNow(done, typing)).toBe(false);
    expect(isAskedNow(advance(done, undo), typing)).toBe(false);
    expect(isAskedNow({ ...typing, present: ['a', 'b'] }, typing)).toBe(true);
    expect(isAskedNow({ past: [], present: [], future: [['b']] }, typing)).toBe(true);
    expect(isAskedNow(typing, { past: [], present: [], future: [] })).toBe(true);
  });

  test('asks about what has changed because something came in by itself', () => {
    const more: HistoryStep<string[]> = { kind: 'insert', change: (made) => [...made, 'x'] };
    const saved: History<string[]> = { past: [[]], present: ['a'], future: [['a', 'b']] };
    const now = advance(saved, more);
    const isBlank = (made: string[]) => made.length === 0;
    expect(hasUnsavedWork(now, saved, isBlank)).toBe(true);
    // With what came in taken away again, redo would still bring it.
    expect(hasUnsavedWork(advance(now, undo), saved, isBlank)).toBe(true);
    expect(hasUnsavedWork(advance(now, undo), now, isBlank)).toBe(true);
    expect(hasUnsavedWork(now, now, isBlank)).toBe(false);
  });
});
