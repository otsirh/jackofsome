import { advance, type History, type HistoryStep } from '@jackofsome/kit';
import { describe, expect, test } from 'vitest';
import { hasUnsaved, movePages, sameContents, turnPages, type Contents, type Page } from '../src/engine/pages.ts';

const nothing: History<Page[]> = { past: [], present: [], future: [] };
const take = (history: History<Page[]>, ...steps: HistoryStep<Page[]>[]) => steps.reduce(advance<Page[]>, history);
const add = (kind: 'rebase' | 'insert', source: string): HistoryStep<Page[]> => ({
  kind, change: (pages) => [...pages, { id: `${source}0`, source, index: 0, turn: 0 }],
});
const turn: HistoryStep<Page[]> = { kind: 'set', change: (pages) => turnPages(pages, new Set(['a0'])) };
const deleteAll: HistoryStep<Page[]> = { kind: 'set', change: () => [] };
const undo = { kind: 'undo' } as const;
const redo = { kind: 'redo' } as const;

describe('leaving the page', () => {
  const opened = take(nothing, add('rebase', 'a'));

  test('asks once something has been done with the pages, and is in no file yet', () => {
    expect(hasUnsaved(nothing, nothing)).toBe(false);
    // The pages of the first files are nothing to lose: those files are still where they were.
    expect(hasUnsaved(opened, nothing)).toBe(false);
    expect(hasUnsaved(take(opened, add('rebase', 'b')), nothing)).toBe(false);
    expect(hasUnsaved(take(opened, add('insert', 'b')), nothing)).toBe(true);
    const turned = take(opened, turn);
    expect(hasUnsaved(turned, nothing)).toBe(true);
    expect(hasUnsaved(turned, turned)).toBe(false);
    expect(hasUnsaved(take(turned, undo), turned)).toBe(false);
    expect(hasUnsaved(take(turned, undo, redo), turned)).toBe(false);
  });

  test('asks also about pages that only undo brings back', () => {
    expect(hasUnsaved(take(opened, deleteAll), nothing)).toBe(false);
    expect(hasUnsaved(take(opened, turn, deleteAll), nothing)).toBe(true);
    expect(hasUnsaved(take(opened, turn, deleteAll), opened)).toBe(true);
  });

  test('asks also about pages that only redo brings back', () => {
    expect(hasUnsaved(take(opened, turn, undo), nothing)).toBe(true);
    expect(hasUnsaved(take(opened, turn, undo), opened)).toBe(true);
    expect(hasUnsaved(take(opened, deleteAll, add('insert', 'b'), undo), opened)).toBe(true);
  });

  test('does not ask about what is already in a file, or was left out of it', () => {
    // Deleted to start over, once the file was made.
    expect(hasUnsaved(take(opened, deleteAll), opened)).toBe(false);
    expect(hasUnsaved(take(opened, deleteAll, undo), opened)).toBe(false);
    // Undone first, and only then made into a file.
    const undone = take(opened, turn, undo);
    expect(hasUnsaved(undone, undone)).toBe(false);
    expect(hasUnsaved(take(undone, redo), undone)).toBe(true);
    expect(hasUnsaved(take(undone, redo, undo), undone)).toBe(false);
    expect(hasUnsaved(take(undone, deleteAll), undone)).toBe(false);
  });
});

test('the same file comes of the same pages, turned and in an order as before, with the same attached files', () => {
  const page = (id: string): Page => ({ id, source: id[0]!, index: Number(id[1]), turn: 0 });
  const pages = ['a0', 'a1', 'b0'].map(page);
  const made: Contents = { pages, withAttached: new Set(['a']) };
  const isSame = (change: Partial<Contents>) => sameContents(made, { ...made, ...change });
  const [first, last] = [new Set(['a0']), new Set(['b0'])];

  expect(isSame({ pages: pages.map((one) => ({ ...one })), withAttached: new Set(['a']) })).toBe(true);
  expect(isSame({ pages: turnPages(pages, first) })).toBe(false);
  expect(isSame({ pages: [1, 2, 3, 4].reduce((now) => turnPages(now, first), pages) })).toBe(true);
  expect(isSame({ pages: movePages(pages, last, 0) })).toBe(false);
  expect(isSame({ pages: movePages(movePages(pages, last, 0), last, 3) })).toBe(true);
  expect(isSame({ pages: pages.slice(1) })).toBe(false);
  expect(isSame({ pages: [...pages, page('b1')] })).toBe(false);
  expect(isSame({ withAttached: new Set() })).toBe(false);
  expect(isSame({ withAttached: new Set(['b']) })).toBe(false);
});
