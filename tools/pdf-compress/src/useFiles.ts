import { ReadBackError } from '@jackofsome/image';
import { FileError, isFolder, LeftOutContext, openFolder, readBytes, untilHere } from '@jackofsome/kit';
import { whyNotOpened } from '@jackofsome/pdf';
import { useContext, useEffect, useRef, useState } from 'react';
import { recode } from './codec.ts';
import type { Outcome, Progress } from './engine/compress.ts';
import { nextOf, NONE, withAdded, withChange, withContents, without, type Item, type Ready } from './files.ts';
import { check, confirmPages, type Opened } from './open.ts';

export const ACCEPT = ['application/pdf'];
/** Writing a PDF anew takes a library that the first screen does without, so it is fetched apart. */
const loadEngine = () => import('./engine/compress.ts');

/**
 * The files of the person and the work on them, one after another: while it is worked on, each takes several times its own
 * size in memory. `limit` is null as long as there is none to go by.
 */
export function useFiles(initialFiles: File[], limit: number | null) {
  const [{ items, listed }, setFiles] = useState(() => withAdded(NONE, initialFiles));
  /** The file that was begun last to be made smaller, and how far that is. */
  const [begun, setBegun] = useState<{ id: string; limit: number; progress: Progress | null } | null>(null);
  const tellLeftOut = useContext(LeftOutContext);

  const change = (id: string, part: Partial<Item>) => setFiles((files) => withChange(files, id, part));

  const open = async ({ id, file, password }: Item, signal: AbortSignal) => {
    try {
      // Ahead of time, so that the work does not wait for it. If this fails, the work asks again.
      loadEngine().catch(() => {});
      if (isFolder(file)) {
        const { files, leftOut } = await orGivenUp(() => openFolder(file, ACCEPT), signal);
        tellLeftOut(leftOut);
        setFiles((all) => withContents(all, id, files));
      } else {
        change(id, { opened: await orGivenUp(() => check(file, password, { keep: !listed, givenUp: signal }), signal) });
      }
    } catch (error) {
      if (signal.aborted) return;
      const failure = whyNotOpened(error);
      if (failure !== 'password' && failure !== 'wrong-password') console.error(error);
      change(id, { failure });
    }
  };

  const shrink = async (id: string, opened: Opened, limit: number, signal: AbortSignal) => {
    try {
      const { bytes, ...outcome } = await smaller(opened, limit, signal, (progress) => signal.aborted || setBegun({ id, limit, progress }));
      // By now the document is let go of, which leaves the room to open the new one.
      if (bytes) await confirmPages(bytes, opened, signal);
      signal.throwIfAborted();
      const blob = bytes && new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
      change(id, { made: { ...outcome, limit, blob }, failed: null });
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      change(id, { failed: { limit, reason: error instanceof ReadBackError ? 'refused' : error instanceof FileError ? error.reason : 'failed' } });
    }
  };

  // One run at a time: a run given up halfway holds its memory until it notices, and the next waits for that.
  const queue = useRef(Promise.resolve());
  const next = nextOf(items, limit, begun);
  useEffect(() => {
    if (!next) return;
    // Given up when the limit changes, when the file is taken away, or for a password that was typed for another one.
    const stop = new AbortController();
    const { id, opened } = next;
    if (opened) {
      setBegun({ id, limit: limit!, progress: null });
      // What was made for another limit is not kept while this one is worked on. In a list it is, because the file may be gone by now.
      if (!listed) change(id, { made: null });
    }
    queue.current = queue.current.then(() => (opened ? shrink(id, opened, limit!, stop.signal) : open(next, stop.signal)));
    return () => stop.abort();
    // Nothing else about a file makes the work on it another one.
  }, [next?.id, next?.opened ? limit : null]);

  return {
    items,
    listed,
    /** What is being worked on, or is about to be. */
    next,
    progress: next && begun?.id === next.id && begun.limit === limit ? begun.progress : null,
    add: (files: File[]) => setFiles((all) => withAdded(all, files)),
    remove: (id: string) => setFiles((all) => without(all, id)),
    unlock: (id: string, password: string) => change(id, { password, failure: null }),
    /** Has the browser asked once more for those that it refused. */
    tryAgain: () => items.forEach(({ id, failed }) => failed?.reason === 'refused' && change(id, { failed: null })),
    /**
     * Nothing is kept here of a file that stays as it was, so before it is handed over is the time to see whether it is still
     * there. If it is not, its row says so, and the others go without it.
     */
    stillThere: async (files: Ready[]): Promise<Ready[]> => {
      const found = [];
      for (const file of files) {
        if (file.isNew || (await canBeRead(file.blob))) found.push(file);
        else change(file.id, { failed: { limit: limit!, reason: 'unreadable' } });
      }
      return found;
    },
  };
}

/** Makes a file fit in the limit. When this is over, the document that it takes for that is let go of. */
async function smaller({ file, size, password }: Opened, limit: number, signal: AbortSignal, onProgress: (progress: Progress) => void): Promise<Outcome> {
  const { compress, load } = await untilHere(loadEngine, signal);
  const doc = await load(await orGivenUp(() => readBytes(file), signal), password);
  return compress(doc, size, { limit, recode, signal, onProgress });
}

/** All of it, because in some browsers only that shows that a part is missing. */
const canBeRead = (file: Blob): Promise<boolean> => readBytes(file).then(() => true, (error: unknown) => !(error instanceof FileError));

/** For how long the next one waits for a run that was given up, in milliseconds. */
const LETTING_GO = 3000;

/**
 * Opening a file cannot be called off, and it holds its memory until it is done. So the next one waits for that. But a file
 * that has to come from iCloud first may take minutes, and once it is given up, the others are not to stand still for it.
 */
async function orGivenUp<T>(work: () => Promise<T>, signal: AbortSignal): Promise<T> {
  // It may have been given up while it waited for its turn.
  signal.throwIfAborted();
  const tooLong = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => setTimeout(() => reject(signal.reason as Error), LETTING_GO), { once: true });
  });
  const result = await Promise.race([work(), tooLong]);
  signal.throwIfAborted();
  return result;
}
