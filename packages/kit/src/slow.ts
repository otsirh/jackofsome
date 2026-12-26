import { useEffect, useState } from 'react';
import { afterAwake } from './awake.ts';

/** After so many seconds without an answer the page says that something is long in coming. That ends nothing: the wait goes on. */
export const SLOW = 10;

/**
 * For whoever waits for a file of the site: calls `say` once it is long in coming. Returns the way to stop, for when it is
 * here or nobody needs it any more. See `untilHere()`, which does all of this by itself.
 */
export function whenSlow(say: () => void): () => void {
  const goOn = () => {
    askForSmall();
    stop = afterAwake(SLOW, goOn);
  };
  let stop = afterAwake(SLOW, () => {
    say();
    goOn();
  });
  return () => stop();
}

/** Whether a file of the site that is waited for is long in coming. The page has a sentence for it, `slow` in `builtIn`. */
export function useSlow(isWaiting = true): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!isWaiting) return;
    const stop = whenSlow(() => setSlow(true));
    return () => {
      stop();
      setSlow(false);
    };
  }, [isWaiting]);
  return isWaiting && slow;
}

/** The question that is on its way. One does for all that is waited for. */
let question: AbortController | undefined;

/**
 * Asks the site for next to nothing. A connection can die without a word, as in a tunnel, and then all that was asked for
 * through it hangs. Chrome looks after it only when something new is asked for and nothing has come for ten seconds by then.
 * If it is dead, Chrome asks for all that hangs once more, through another one, also for scripts, which a page cannot ask
 * for twice. Without this question that takes minutes. Safari and Firefox find out by themselves.
 */
function askForSmall(): void {
  question?.abort();
  question = new AbortController();
  fetch(import.meta.env.BASE_URL, { method: 'HEAD', cache: 'no-store', signal: question.signal }).catch(() => {});
}
