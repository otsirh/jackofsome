import { useCallback, useState } from 'react';

interface History<T> {
  past: T[];
  present: T;
  future: T[];
}

/** Undoable state. `replace` changes the present without adding an undo step, for drags in progress. */
export function useHistory<T>(initial: T) {
  const [history, setHistory] = useState<History<T>>({ past: [], present: initial, future: [] });

  const set = useCallback((change: (present: T) => T) => {
    setHistory(({ past, present }) => ({ past: [...past, present], present: change(present), future: [] }));
  }, []);
  const replace = useCallback((change: (present: T) => T) => {
    setHistory((current) => ({ ...current, present: change(current.present) }));
  }, []);
  const undo = useCallback(() => {
    setHistory((current) => {
      const { past, present, future } = current;
      return past.length === 0 ? current : { past: past.slice(0, -1), present: past.at(-1)!, future: [present, ...future] };
    });
  }, []);
  const redo = useCallback(() => {
    setHistory((current) => {
      const { past, present, future } = current;
      return future.length === 0 ? current : { past: [...past, present], present: future[0]!, future: future.slice(1) };
    });
  }, []);

  return { present: history.present, canUndo: history.past.length > 0, canRedo: history.future.length > 0, set, replace, undo, redo };
}
