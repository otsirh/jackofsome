import { useEffect } from 'react';
import { useBlocker } from 'react-router';
import { holdPull } from './holdPull.ts';

const unsaved = new Set<object>();
const onBeforeUnload = (event: BeforeUnloadEvent) => {
  event.preventDefault();
  // Chrome goes only by this one before version 119, and closes the tab without a question.
  event.returnValue = true;
};

/**
 * Has the browser ask before the tab is closed, for as long as something of `owner` would be lost with it. It asks nothing
 * inside the site, and does not need the tool to be on the screen. The browser is told only while there is something to
 * lose: Firefox does not keep a page for "Back" that may want to ask.
 */
export function askBeforeClosing(owner: object, dirty: boolean): void {
  if (dirty) unsaved.add(owner);
  else unsaved.delete(owner);
  const isLoss = unsaved.size > 0;
  // Adding it once more changes nothing.
  if (isLoss) window.addEventListener('beforeunload', onBeforeUnload);
  else window.removeEventListener('beforeunload', onBeforeUnload);
  holdPull(isLoss);
}

/** Asks before unsaved work is lost, both when leaving the site and inside it. */
export function useUnsavedGuard(dirty: boolean, question: string): void {
  useEffect(() => {
    if (!dirty) return;
    const owner = {};
    askBeforeClosing(owner, true);
    return () => askBeforeClosing(owner, false);
  }, [dirty]);

  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm(question)) blocker.proceed();
    else blocker.reset();
  }, [blocker, question]);
}
