import { newFileName, type FileFailure } from '@jackofsome/kit';
import type { OpenFailure } from '@jackofsome/pdf';
import type { Outcome } from './engine/compress.ts';
import type { Opened } from './open.ts';

/** What came of the work on a file. */
export interface Made extends Omit<Outcome, 'bytes'> {
  /** The limit that it was made for. */
  limit: number;
  /** The new file. Null if none could be made that is smaller than the original. As a blob, because a browser can put that on the disk. */
  blob: Blob | null;
}

export interface Item {
  id: string;
  /** The file as it came. A folder is here too, until it is opened. Then the PDFs in it take its place. */
  file: File;
  /** What was typed to open it with. */
  password: string;
  /** Null until it is open. */
  opened: Opened | null;
  /** Why it does not open. */
  failure: OpenFailure | null;
  /** It has not arrived yet, from iCloud or a network drive for example. */
  isLate: boolean;
  /** What was made of it last, whatever has failed since: if the file is gone by now, nobody can make it again. */
  made: Made | null;
  /** The limit for which nothing came of it, if that was the last one, and why. `refused`: the browser does not let the page read what it draws. */
  failed: { limit: number; reason: 'failed' | 'refused' | FileFailure } | null;
}

export interface Files {
  items: Item[];
  /** There are several, or there were. They stand in a list then, and it stays one also when a single file is left in it. */
  listed: boolean;
}

export const NONE: Files = { items: [], listed: false };

/** The file opens only with a password, and the right one has not been typed yet. */
export const isLocked = (failure: OpenFailure | null) => failure === 'password' || failure === 'wrong-password';

/** Why nothing came of the work for this limit. Null if something did, or still may. */
export const failureFor = ({ failed }: Item, limit: number | null) =>
  failed && failed.limit === limit && failed.reason !== 'refused' ? failed.reason : null;

export function withAdded({ items, listed }: Files, files: File[]): Files {
  // A single file that did not open is nothing that anybody would miss, so what comes after it takes its place. In a list it
  // has a row of its own, and goes when the person says so.
  const stay = listed ? items : items.filter(({ failure }) => !failure || isLocked(failure));
  return listOf([...stay, ...files.map(newItem)], listed);
}

export const without = ({ items, listed }: Files, id: string): Files => listOf(items.filter((item) => item.id !== id), listed);

/** What was in a folder takes its place. */
export const withContents = ({ items, listed }: Files, id: string, files: File[]): Files =>
  listOf(items.flatMap((item) => (item.id === id ? files.map(newItem) : item)), listed);

export const withChange = ({ items, listed }: Files, id: string, part: Partial<Item>): Files =>
  listOf(items.map((item) => (item.id === id ? { ...item, ...part } : item)), listed);

function newItem(file: File): Item {
  return { id: crypto.randomUUID(), file, password: '', opened: null, failure: null, isLate: false, made: null, failed: null };
}

function listOf(items: Item[], listed: boolean): Files {
  const several = items.length > 1 || (listed && items.length > 0);
  return { items: several ? items.map(withoutCopy) : items, listed: several };
}

/** A single file is kept as a copy. For those of many a phone may not have the room, so each of them is read again where it is. */
const withoutCopy = (item: Item): Item =>
  item.opened && item.opened.file !== item.file ? { ...item, opened: { ...item.opened, file: item.file } } : item;

/** Whether something is still to be done with it: it is not open yet, or nothing has come of this limit so far. */
export function isDue({ opened, failure, made, failed }: Item, limit: number | null): boolean {
  if (!opened) return !failure;
  return limit !== null && opened.size > limit && made?.limit !== limit && failed?.limit !== limit;
}

/**
 * What to work on next. All files are opened before the first of them is made smaller: that is quick, and whoever has to
 * type a password or to look for a file that is whole should hear of it at once. What was begun is finished first, so that
 * nobody loses time by adding files. Only a password is tried right away, because somebody is waiting for the answer. One
 * that has not arrived yet lets the others go first.
 */
export function nextOf(items: Item[], limit: number | null, begun: { id: string; limit: number } | null): Item | null {
  const due = items.filter((item) => !item.isLate && isDue(item, limit));
  const closed = due.filter(({ opened }) => !opened);
  return closed.find(({ password }) => password !== '')
    ?? due.find(({ id, opened }) => opened && id === begun?.id && limit === begun.limit)
    ?? closed[0] ?? due[0] ?? null;
}

/** A file as the person gets it. */
export interface Ready {
  id: string;
  name: string;
  blob: Blob;
  /** How many bytes it had when it came, and how many it has now. */
  before: number;
  after: number;
  /** Not the file that came. */
  isNew: boolean;
}

/**
 * All that is ready, for this limit. That includes the files that are small enough as they came, or cannot get any smaller:
 * whoever sends off what was downloaded should not have to notice that one of them is missing. It leaves out only those
 * that something is wrong with, and their rows say what.
 */
export function readyFor(items: Item[], limit: number | null): Ready[] {
  return items.flatMap((item) => {
    const { id, file, opened, made, failed } = item;
    if (!opened || limit === null || failed?.limit === limit || isDue(item, limit)) return [];
    const blob = opened.size > limit ? made!.blob : null;
    const before = opened.size;
    return blob
      ? { id, name: smallerName(file), blob, before, after: blob.size, isNew: true }
      : { id, name: newFileName(file.name, '.pdf'), blob: opened.file, before, after: before, isNew: false };
  });
}

export const smallerName = ({ name }: File): string => newFileName(name, '-small.pdf');
