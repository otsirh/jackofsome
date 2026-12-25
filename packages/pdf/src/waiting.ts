import { attempt, forgetFailures, LoadError } from '@jackofsome/kit';
import { useSyncExternalStore } from 'react';

/** All that waits for a file of the site that did not arrive, each as the way to ask for it again. */
const waiting = new Set<() => Promise<void>>();
/** Why the last of them did not arrive. */
let missing: LoadError | null = null;
const listeners = new Set<() => void>();

function say(why: LoadError | null): void {
  missing = why;
  listeners.forEach((listener) => listener());
}

/** Asks for everything that is missing, and fails with the reason if some of it still does not arrive. */
async function askAgain(): Promise<void> {
  // More may join them while these are on their way.
  while (waiting.size > 0) {
    forgetFailures();
    const answers = await Promise.allSettled([...waiting].map((ask) => ask()));
    const failed = answers.find((answer) => answer.status === 'rejected');
    if (failed) throw failed.reason;
  }
}

/**
 * Loads something made of files of the site, and if one of them does not arrive, waits until it does. That can take
 * long, so `MissingNotice` says it meanwhile, and asks again. A mistake in the code comes out as it is.
 */
export function untilHere<T>(load: () => Promise<T>, givenUp?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    let isOver = false;
    const end = () => {
      isOver = true;
      givenUp?.removeEventListener('abort', giveUp);
      if (waiting.delete(ask) && waiting.size === 0) say(null);
    };
    const giveUp = () => {
      end();
      reject(givenUp!.reason);
    };
    const ask = async () => {
      try {
        resolve(await attempt(load, askAgain));
      } catch (error) {
        // Two may be asking at the same time, and the one that failed may be the last to say so.
        if (isOver) return;
        if (error instanceof LoadError) {
          waiting.add(ask);
          say(error);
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
