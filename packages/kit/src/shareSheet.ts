import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

interface Waiting {
  /** Every one is a new message. */
  key: string;
  file: File;
  /** Whether what is on the screen is still what is in the file. */
  isUpToDate: () => boolean;
  /** Tells whoever has made it whether the person has it. */
  tell: (isTaken: boolean) => void;
}

/** What the shell says to a person who has the page open inside another app. */
interface Said {
  /** The notice about that was closed. Once is enough. */
  isClosed: boolean;
  /** How often it has come back since, because a file was asked for and nobody knows what has become of it. */
  times: number;
  /** A file that is finished, and that the browser has not let through. */
  waiting: Waiting | null;
}

let said: Said = { isClosed: false, times: 0, waiting: null };
const listeners = new Set<() => void>();
const tellListeners = () => listeners.forEach((listener) => listener());

function say(change: Partial<Said>): void {
  said = { ...said, ...change };
  tellListeners();
}

const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useSaidInsideApp = () => ({
  ...useSyncExternalStore(listen, () => said),
  isUpToDate: useSyncExternalStore(listen, () => said.waiting?.isUpToDate() ?? false),
});

export const closeNotice = () => say({ isClosed: true });
export const remindOfNotice = () => say({ isClosed: false, times: said.times + 1 });

/** Nothing waits any more, and whoever has made the file hears whether the person has it. */
function end(waiting: Waiting, isTaken: boolean): void {
  if (said.waiting === waiting) say({ waiting: null });
  waiting.tell(isTaken);
}

/**
 * Hands a file to the share sheet of the system, where it can be saved or sent on, and says in the end whether the person
 * has taken it. Whoever closes the sheet has not, and nothing is wrong with that.
 *
 * The browser opens the sheet only right after a press, in Safari's engine within two seconds. If it took longer to make the
 * file, it waits here, and the shell says that it is ready, with a button that hands it over at once. `isUpToDate` belongs to
 * such a file. Without it the file was there at the press.
 */
export async function share(file: File, isUpToDate?: () => boolean): Promise<boolean> {
  const { waiting } = said;
  // An older version of this one, or of work that has changed since.
  if (waiting && (waiting.file.name === file.name || !waiting.isUpToDate())) end(waiting, false);
  const outcome = await openSheet(file);
  if (outcome !== 'refused') return outcome === 'taken';
  if (!isUpToDate) {
    // Another press would be no better, so only a browser helps.
    remindOfNotice();
    return false;
  }
  if (said.waiting) end(said.waiting, false);
  return new Promise((tell) => say({ waiting: { key: crypto.randomUUID(), file, isUpToDate, tell } }));
}

async function openSheet(file: File): Promise<'taken' | 'closed' | 'refused'> {
  try {
    await navigator.share({ files: [file] });
    return 'taken';
  } catch (error) {
    return (error as Error).name === 'AbortError' ? 'closed' : 'refused';
  }
}

/** For the button of a file that waits, right when it is pressed. One that is not up to date any more is not handed over. */
export async function takeWaiting(): Promise<void> {
  const { waiting } = said;
  if (!waiting?.isUpToDate()) return;
  const outcome = await openSheet(waiting.file);
  if (outcome === 'taken') end(waiting, true);
  // It was not too late this time.
  if (outcome === 'refused') remindOfNotice();
}

export function dismissWaiting(): void {
  if (said.waiting) end(said.waiting, false);
}

/**
 * For a tool that takes a while to make its file: whether the work on the screen is still the same as when the file was
 * asked for. `downloadBlob()` takes this along with the file, in case that has to wait for another press.
 */
export function useUpToDate<T>(work: T, isSame: (one: T, other: T) => boolean = Object.is): () => boolean {
  const now = useRef(work);
  useLayoutEffect(() => {
    now.current = work;
    // What the shell says of the file goes by this.
    tellListeners();
  });
  useEffect(() => () => {
    // When the tool is gone, its file can still be had, but nobody could make another one.
    if (said.waiting && !said.waiting.isUpToDate()) end(said.waiting, false);
  }, []);
  return () => isSame(work, now.current);
}
