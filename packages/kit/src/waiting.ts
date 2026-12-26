import { useSyncExternalStore } from 'react';
import { attempt, forgetFailures, LoadError } from './loading.ts';
import { whenSlow } from './slow.ts';

/** All that waits for a file of the site, once there is something to say about it: each as the way to ask for it again, with the reason. */
const waiting = new Map<() => Promise<unknown>, LoadError>();
/** It may still come, and there is nothing that anybody could do. It is one for all, so that nobody hears it twice. */
const slow = new LoadError('slow', askAgain);
/** What is said of all this. */
let missing: LoadError | null = null;
const listeners = new Set<() => void>();

/** Why this waits now, or null if it does not wait any more. */
function note(ask: () => Promise<unknown>, why: LoadError | null): void {
  // The newest is the last one, also if it has been in here for some other reason.
  waiting.delete(ask);
  if (why) waiting.set(ask, why);
  const reasons = [...waiting.values()];
  // Where something has failed, there is something to do, so that comes first.
  missing = reasons.findLast((reason) => reason !== slow) ?? reasons.at(-1) ?? null;
  listeners.forEach((listener) => listener());
}

/**
 * Asks for everything that has failed, and fails with the reason as soon as some of it still does not arrive. What is only
 * long in coming is on its way.
 */
async function askAgain(): Promise<void> {
  const failed = () => [...waiting].filter(([, why]) => why !== slow).map(([ask]) => ask);
  // More may join them while these are on their way.
  while (failed().length > 0) {
    forgetFailures();
    await Promise.all(failed().map((ask) => ask()));
  }
}

/**
 * Loads something made of files of the site, and if one of them does not arrive, waits until it does. That can take
 * long, so `MissingNotice` says it meanwhile, and asks again. It also says when one is long in coming: a connection that
 * hangs is not a failure for any browser. A mistake in the code comes out as it is.
 */
export function untilHere<T>(load: () => Promise<T>, givenUp?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    let isOver = false;
    /** Ends the count of the seconds without an answer. */
    let stop: (() => void) | undefined;
    const end = () => {
      isOver = true;
      stop?.();
      givenUp?.removeEventListener('abort', giveUp);
      note(ask, null);
    };
    const giveUp = () => {
      end();
      reject(givenUp!.reason);
    };
    const ask = async () => {
      // The page may ask once more before there is an answer.
      stop ??= whenSlow(() => note(ask, slow));
      try {
        resolve(await attempt(load, askAgain));
      } catch (error) {
        // Two may be asking at the same time, and the one that failed may be the last to say so.
        if (isOver) return;
        if (error instanceof LoadError) {
          stop?.();
          stop = undefined;
          note(ask, error);
          throw error;
        }
        reject(error);
      }
      end();
    };
    if (givenUp?.aborted) return giveUp();
    givenUp?.addEventListener('abort', giveUp);
    ask().catch(() => {});
  });
}

const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Why something on the screen has to wait for a file of the site, or null if nothing does. */
export const useMissing = (): LoadError | null => useSyncExternalStore(listen, () => missing);
