import { useSyncExternalStore } from 'react';
import { askBeforeClosing } from './guard.ts';

/**
 * What a tool keeps until the tab is closed: whoever goes elsewhere on the site and comes back finds it as it was. This is
 * for work that is small enough to hold on to, such as a text. It returns a hook for the tool, used like `useState`.
 *
 * It stays in memory and nowhere else. The storage of the browser and its history would outlive the tab, and these are
 * people's documents. So closing the tab loses it, and the browser asks first if `isUnsaved` says that this would be a loss.
 * That goes for the whole site, and not only for the page of the tool.
 */
export function keep<T>(initial: T, isUnsaved: (kept: T) => boolean) {
  let kept = initial;
  const readers = new Set<() => void>();
  const subscribe = (reader: () => void) => {
    readers.add(reader);
    return () => void readers.delete(reader);
  };
  /** Works also while the tool is not on the screen: a file that takes a while to be read may arrive then. */
  const change = (step: (kept: T) => T) => {
    kept = step(kept);
    askBeforeClosing(change, isUnsaved(kept));
    for (const reader of readers) reader();
  };
  return () => [useSyncExternalStore(subscribe, () => kept), change] as const;
}
