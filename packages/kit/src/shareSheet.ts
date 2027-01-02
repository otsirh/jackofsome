import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { isInsideApp } from './insideApp.ts';

interface Waiting {
  /** Every one is a new message. */
  key: string;
  file: File;
  /** Whether what is on the screen is still what is in the file. */
  isUpToDate: () => boolean;
  instead: () => boolean;
  /** Tells whoever has made it whether the person has it. */
  tell: (isTaken: boolean) => void;
}

/** What the shell says of files that may not be saved here, or that wait for the share sheet. */
interface Said {
  /** The notice about the page being open inside another app was closed. Once is enough. */
  isClosed: boolean;
  /** How often it has come back since, because a file was asked for and nobody knows what has become of it. */
  times: number;
  /** A file that is finished, and that the browser has not let through. */
  waiting: Waiting | null;
  /** Set if the file that was asked for last is nowhere, because the browser had no room for it. Every time it is a new message. */
  noRoom: string | null;
}

let said: Said = { isClosed: false, times: 0, waiting: null, noRoom: null };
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
export const useSaidOfFiles = () => ({
  ...useSyncExternalStore(listen, () => said),
  isUpToDate: useSyncExternalStore(listen, () => said.waiting?.isUpToDate() ?? false),
});

export const closeNotice = () => say({ isClosed: true });
export const remindOfNotice = () => say({ isClosed: false, times: said.times + 1 });
export const sayNoRoom = () => say({ noRoom: crypto.randomUUID() });
export const closeNoRoom = () => void (said.noRoom && say({ noRoom: null }));

/**
 * Whether there is a button that shares a file of this type, beside the one that saves it. That is so on a phone or a tablet
 * whose browser hands such files on. On a computer nobody looks for it, and inside another app the other button does the same.
 */
export function isShareable(type: string): boolean {
  if (isInsideApp() || !matchMedia('(pointer: coarse)').matches) return false;
  // On Android, Chrome says of any file that it can be shared, and then refuses all but a few types. Of those that are made
  // here it lets the PDF files and the pictures through. Safari, which is known by this, takes them all.
  if (!('GestureEvent' in window) && !/^(application\/pdf$|image\/)/.test(type)) return false;
  return navigator.canShare?.({ files: [new File([], 'file', { type })] }) ?? false;
}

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
 *
 * If the sheet does not open right after a press either, another one would be no better. `instead` is for that, and says
 * whether the person has the file then.
 */
export async function share(file: File, isUpToDate: (() => boolean) | undefined, instead: () => boolean): Promise<boolean> {
  const { waiting } = said;
  // An older version of this one, or of work that has changed since.
  if (waiting && (waiting.file.name === file.name || !waiting.isUpToDate())) end(waiting, false);
  try {
    return await openSheet([file]);
  } catch {
    if (!isUpToDate) return instead();
    if (said.waiting) end(said.waiting, false);
    return new Promise((tell) => say({ waiting: { key: crypto.randomUUID(), file, isUpToDate, instead, tell } }));
  }
}

/** Says whether the person has taken the files, or has closed the sheet again. Throws if there was no sheet for them. */
export async function openSheet(files: File[]): Promise<boolean> {
  try {
    await navigator.share({ files });
    return true;
  } catch (error) {
    if ((error as Error).name === 'AbortError') return false;
    throw error;
  }
}

/** For the button of a file that waits, right when it is pressed. One that is not up to date any more is not handed over. */
export async function takeWaiting(): Promise<void> {
  const { waiting } = said;
  if (!waiting?.isUpToDate()) return;
  if (await openSheet([waiting.file]).catch(waiting.instead)) end(waiting, true);
}

export function dismissWaiting(): void {
  if (said.waiting) end(said.waiting, false);
}

/**
 * For a tool that takes a while to make its file: whether the work on the screen is still the same as when the file was
 * asked for, or as it was in what the file was `made` from. `downloadBlob()` takes this along with the file, in case that has
 * to wait for another press.
 */
export function useUpToDate<T>(work: T, isSame: (one: T, other: T) => boolean = Object.is): (made?: T) => boolean {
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
  return (made = work) => isSame(made, now.current);
}
