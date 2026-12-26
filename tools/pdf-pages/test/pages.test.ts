import { advance, type History, type HistoryStep } from '@jackofsome/kit';
import { describe, expect, test } from 'vitest';
import { hasUnsaved, turnPages, type Page } from '../src/engine/pages.ts';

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
