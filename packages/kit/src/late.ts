import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { afterAwake } from './awake.ts';
import { readBytes } from './reading.ts';
import { SLOW } from './slow.ts';

/** A file of the person is long in coming. `here` is when it has come. */
export class LateError extends Error {
  constructor(readonly here: Promise<void>) {
    super('The file has not arrived yet');
  }

  /**
   * For a list that goes on with the others meanwhile: `mark` puts it down there that this one is late, and later that it is
   * here. The first is drawn at once. If the file came in the same moment, the list would otherwise be as it was before, and
   * this one would never have another turn.
   */
  tell(mark: (isLate: boolean) => void): void {
    flushSync(() => mark(true));
    void this.here.then(() => mark(false));
  }
}

/** A file that is here can be read at once. It gets only so many seconds for that where it probably is not here. */
const A_LOOK = 1;
/** How many are late now, also of those that nobody waits for any more: what lies beside them will not come any sooner. */
let late = 0;
/** Those that came late. They are let through the next time: where every look takes that long, none would ever have its turn. */
const come = new WeakSet<Blob>();

/**
 * Waits for a file of the person, for whoever opens several of them one after another. One can be there to be chosen, and
 * still has to come from iCloud or from a network drive first. That takes minutes, or never ends, and no browser says so.
 * If not a byte of it is here after ten seconds, this rejects with a `LateError`. Then the next file can have its turn, and
 * this one another as soon as it is here. While one is late the next ones get only a second: they may all lie in one place.
 */
export async function arrivalOf(file: Blob, givenUp?: AbortSignal, seconds = late > 0 ? A_LOOK : SLOW): Promise<void> {
  givenUp?.throwIfAborted();
  if (come.delete(file)) return;
  // Whether it can be read, whoever opens it finds out, and also why not.
  const here = readBytes(file, 1).then(() => {}, () => {});
  let stop = () => {};
  const inVain = new Promise<never>((_, reject) => {
    // At once, and not as in `orGivenUp()`: there is no memory yet that the next one would have to wait for.
    givenUp?.addEventListener('abort', () => reject(givenUp.reason as Error), { once: true });
    stop = afterAwake(seconds, () => {
      late += 1;
      reject(new LateError(here.then(() => {
        late -= 1;
        come.add(file);
      })));
    });
  });
  await Promise.race([here, inVain]).finally(() => stop());
}

/** Whether the file that is being opened is long in coming, for whoever opens a single one. */
export function useLate(file: Blob | null | undefined): boolean {
  const [isLate, setIsLate] = useState(false);
  useEffect(() => {
    if (!file) return;
    const stop = new AbortController();
    // Nearly always it is open long before that, and then nobody has to look.
    const callOff = afterAwake(SLOW - A_LOOK, () => {
      arrivalOf(file, stop.signal, A_LOOK).catch((error: unknown) => {
        if (error instanceof LateError) error.tell((isLate) => stop.signal.aborted || setIsLate(isLate));
      });
    });
    return () => {
      callOff();
      stop.abort();
      setIsLate(false);
    };
  }, [file]);
  return isLate;
}
