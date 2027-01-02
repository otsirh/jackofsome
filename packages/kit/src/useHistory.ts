import { useCallback, useReducer } from 'react';
import { useMessages } from './i18n.ts';
import { messages } from './messages.ts';
import { say } from './said.tsx';

export interface History<T> {
  past: T[];
  present: T;
  /** What was undone and can be redone, the next one first. */
  future: T[];
}

type Change<T> = (state: T) => T;
export type HistoryStep<T> = { kind: 'undo' | 'redo' } | { kind: 'set' | 'replace' | 'insert' | 'rebase'; change: Change<T> } | { kind: 'amend'; from: T; change: Change<T> };

/** The history one step later. Apart from the hook, so that it can be tested without a page. */
export function advance<T>(history: History<T>, step: HistoryStep<T>): History<T> {
  const { past, present, future } = history;
  switch (step.kind) {
    case 'undo':
      return past.length === 0 ? history : { past: past.slice(0, -1), present: past.at(-1)!, future: [present, ...future] };
    case 'redo':
      return future.length === 0 ? history : { past: [...past, present], present: future[0]!, future: future.slice(1) };
    case 'set':
      return { past: [...past, present], present: step.change(present), future: [] };
    case 'replace': {
      const next = step.change(present);
      // Back where the step began, there is nothing to take back any more.
      return next === past.at(-1) ? { ...history, past: past.slice(0, -1), present: next } : { ...history, present: next };
    }
    case 'insert':
      return { past: [...past, present], present: step.change(present), future: future.map(step.change) };
    case 'rebase':
      return { past: past.map(step.change), present: step.change(present), future: future.map(step.change) };
    case 'amend': {
      const all = [...past, present, ...future];
      const first = all.indexOf(step.from);
      if (first === -1) return history;
      const next = all.map((state, index) => (index < first ? state : step.change(state)));
      return { past: next.slice(0, past.length), present: next[past.length]!, future: next.slice(past.length + 1) };
    }
  }
}

/**
 * Whether leaving would lose work that is in no file. It is one rule for all tools, so that they ask alike.
 *
 * `saved` is where the history was when the last file was asked for, or at the opening if there is none yet. `isBlank`
 * tells the states in which nobody has done anything, such as the one right after the opening. `isSame` is for a tool in
 * which the same can come of two of them: a text that went into the file while it was typed is another object once it is done.
 *
 * What is on the screen counts, unless it is what went into that file. An empty screen stands for what undo would bring
 * back to it. And what redo leads to counts, unless it was a step of the history by then: it is in the file, or it was
 * taken back before the file was made.
 */
export function hasUnsavedWork<T>(
  now: History<T>, saved: History<T>, isBlank: (state: T) => boolean, isSame: (one: T, other: T) => boolean = Object.is,
): boolean {
  const shown = ({ past, present }: History<T>) => [...past, present].findLast((state) => !isBlank(state));
  const [work, inFile] = [shown(now), shown(saved)];
  if (work !== undefined && work !== inFile && (inFile === undefined || !isSame(work, inFile))) return true;
  const known = new Set([...saved.past, saved.present, ...saved.future]);
  return now.future.some((state) => !isBlank(state) && !known.has(state) && ![...known].some((other) => isSame(state, other)));
}

/**
 * Undoable state. `replace` changes the present without adding an undo step, for drags in progress. If it brings back the
 * very state from before the last step, that step is gone.
 *
 * `insert` and `rebase` are for what comes in by itself, such as a file that takes a while to open. Meanwhile
 * other things may have been done and undone, so what can be redone stays, and gets it too. `insert` is a step
 * to undo. `rebase` is not: it changes what the work starts from, as if it had been so before the first step.
 *
 * `amend` is for what belongs to a step and takes a while to be known. It changes the state that this step led to, and all
 * that came after it, wherever undo and redo have been since. If that state is gone by then, nothing happens.
 */
export function useHistory<T>(initial: T) {
  const [history, take] = useReducer(advance<T>, { past: [], present: initial, future: [] });

  const set = useCallback((change: Change<T>) => take({ kind: 'set', change }), []);
  const replace = useCallback((change: Change<T>) => take({ kind: 'replace', change }), []);
  const insert = useCallback((change: Change<T>) => take({ kind: 'insert', change }), []);
  const rebase = useCallback((change: Change<T>) => take({ kind: 'rebase', change }), []);
  const amend = useCallback((from: T, change: Change<T>) => take({ kind: 'amend', from, change }), []);
  const { undone, redone } = useMessages(messages);
  const [canUndo, canRedo] = [history.past.length > 0, history.future.length > 0];
  // What is gone or back again, only the eyes can tell.
  const undo = useCallback(() => {
    take({ kind: 'undo' });
    if (canUndo) say(undone);
  }, [canUndo, undone]);
  const redo = useCallback(() => {
    take({ kind: 'redo' });
    if (canRedo) say(redone);
  }, [canRedo, redone]);

  return { ...history, canUndo, canRedo, set, replace, insert, rebase, amend, undo, redo };
}
