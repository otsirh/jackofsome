import type { PDFDocument } from '@cantoo/pdf-lib';
import { FileError, isWordType, LoadError, PackageError, readBytes, realType, untilHere, type FileFailure } from '@jackofsome/kit';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { blamesFile, lacksRoom } from './blame.ts';
import type { PageRef } from './page-tree.ts';
import { spellings } from './password.ts';
import { loadPdfjs } from './pdfjs.ts';
import { watch } from './whole.ts';
import { folders, startWorker, type OwnWorker } from './worker.ts';

export type { PageRef };

/**
 * `other-lock`: no password opens the file here, because it is locked for certain people or programs. `missing`: a file of the
 * site did not come. `browser`: nothing is known to be wrong with the file either, but this browser lacks something that is
 * needed, or the mistake is ours.
 */
export type OpenFailure = 'password' | 'wrong-password' | 'other-lock' | 'xfa' | 'no-pages' | 'word' | 'invalid' | 'missing' | 'browser' | FileFailure;

export class OpenError extends Error {
  constructor(readonly reason: OpenFailure, options?: ErrorOptions) {
    super(reason, options);
  }
}

export interface OpenDocument {
  doc: PDFDocumentProxy;
  /**
   * The file that is shown, and whatever is made of it has to be made of these. It is the original, except if its form
   * kept pdf.js from showing it: then that is mended.
   */
  bytes: Uint8Array;
  /**
   * The password that unlocked the file, as `load` from `@jackofsome/pdf/write` is to be given it:
   * not what was typed, but the one of its `spellings` that the file is locked with. Empty if the
   * file is locked only against changes and opens without one, null if it is not locked.
   */
  password: string | null;
  /** What was heard so far from the worker that reads it. `isReadWhole` goes by it. */
  heard: OwnWorker['heard'];
  close: () => void;
}

/** What any error on the way to an open file comes to. A file is called damaged only if pdf.js has said so. */
export function whyNotOpened(error: unknown): OpenFailure {
  // What it takes to open a file is waited for, so this should not get here. If it does, nobody is to blame.
  if (error instanceof LoadError) return 'missing';
  if (error instanceof OpenError || error instanceof FileError) return error.reason;
  // The sentence for `invalid` says that it may be another kind of file, and this one surely is.
  if (error instanceof PackageError) return 'invalid';
  return blamesFile(error) ? 'invalid' : 'browser';
}

/** Opens the file that a person has chosen, and goes by what is in it: a PDF may be called .docx, and a Word file .pdf. */
export async function openFile(file: File, typed = '', givenUp?: AbortSignal): Promise<OpenDocument> {
  const bytes = await readBytes(file);
  try {
    return await openDocument(bytes, typed, givenUp);
  } catch (error) {
    // Many official forms are Word files, so the tools say what to do with one.
    const isWord = error instanceof OpenError && error.reason === 'invalid' && isWordType(await realType(file));
    throw isWord ? new OpenError('word', { cause: error }) : error;
  }
}

/**
 * Opens a PDF for reading and drawing. If that fails, `whyNotOpened` tells the reason from the error. If a file of the site is
 * missing for it, this waits for that, and so does whatever is asked of the document later. See `untilHere`. All of this is
 * given up when the document is closed, and with the signal.
 */
export async function openDocument(bytes: Uint8Array, typed = '', givenUp?: AbortSignal): Promise<OpenDocument> {
  const untried = spellings(typed);
  let password = untried.shift()!;
  const { task, heard, close } = await load(bytes, password, true, givenUp);
  // The worker keeps the file while it asks for another password, so only the password is sent again.
  task.onPassword = (answer: (password: string | Error) => void) => {
    const next = untried.shift();
    if (next === undefined) return answer(new Error('Every spelling has been tried'));
    password = next;
    answer(password);
  };
  try {
    const doc = await task.promise;
    if (doc.isPureXfa) throw new OpenError('xfa');
    if (!(await hasPages(doc))) throw new OpenError('no-pages');
    const opened = { doc, bytes, password: (await isLocked(doc)) ? password : null, heard, close };
    // pdf.js reads the whole form before it draws the first page with something on it, and remembers what it has read. If it
    // cannot, all such pages are lost.
    const readable = await doc.getFieldObjects().then(() => opened, () => withFormMended(opened, givenUp));
    const unwatch = watch(readable, (givenUp) => openDocument(readable.bytes, readable.password ?? '', givenUp));
    givenUp?.addEventListener('abort', unwatch);
    return {
      ...readable,
      close() {
        unwatch();
        readable.close();
      },
    };
  } catch (error) {
    close();
    if (error instanceof OpenError) throw error;
    if (error instanceof (await loadPdfjs()).PasswordException) {
      throw new OpenError(typed ? 'wrong-password' : 'password', { cause: error });
    }
    // pdf.js reads an XFA form only in a file that is nothing else, and some of them it cannot
    // take. A file that opens once the form is left alone is such a form, and not a damaged file.
    const plain = await load(bytes, password, false, givenUp);
    const opens = await plain.task.promise.then(() => true, () => false);
    plain.close();
    const reason = opens ? 'xfa' : whyNotOpened(error);
    throw new OpenError(reason === 'invalid' ? await faultIn(bytes, givenUp) : reason, { cause: error });
  }
}

/** What is wrong with a file that cannot be read. If it has a lock that nobody here can open, it is not known to be damaged. */
async function faultIn(bytes: Uint8Array, givenUp?: AbortSignal): Promise<OpenFailure> {
  const { isLockedOtherwise } = await untilHere(() => import('./other-lock.ts'), givenUp);
  return (await isLockedOtherwise(bytes)) ? 'other-lock' : 'invalid';
}

/** The same file with a form that pdf.js can read. If there is no mending it, the file is shown as it is, and the pages say that they cannot be. */
async function withFormMended(opened: OpenDocument, givenUp?: AbortSignal): Promise<OpenDocument> {
  const { mendForm } = await untilHere(() => import('./odd-form.ts'), givenUp);
  const bytes = await mendForm(opened.bytes, opened.password).catch(() => null);
  if (!bytes) return opened;
  const { task, heard, close } = await load(bytes, '', true, givenUp);
  try {
    const doc = await task.promise;
    await doc.getFieldObjects();
    opened.close();
    return { ...opened, doc, bytes, heard, close };
  } catch {
    close();
    return opened;
  }
}

/**
 * Fails if the file cannot be saved. pdf.js, which shows it, forgives more than pdf-lib, which writes it, and that has
 * to come out before anybody works on the file, not after. `pages` are the ones that are shown, if all of them can be.
 * Gives back what pdf-lib has read.
 */
export async function checkSaving(bytes: Uint8Array, password: string | null, pages?: PageRef[], givenUp?: AbortSignal): Promise<PDFDocument> {
  const writing = await untilHere(() => import('./write.ts'), givenUp);
  return writing.load(bytes, password, { pages }).catch(async (cause: unknown) => {
    // By now this browser has read the file, so it is the file, whatever kind of error pdf-lib ends with. Except if the
    // browser has no room for it.
    throw new OpenError(lacksRoom(cause) ? 'browser' : await faultIn(bytes, givenUp), { cause });
  });
}

/**
 * pdf.js looks for the pages itself only in a file that says it has two or more. Below that it takes
 * the file's word: the one page may not be there, and pages that the file does not count are not
 * found. So the tools say that no pages were found, and not that there are none.
 */
async function hasPages(doc: PDFDocumentProxy): Promise<boolean> {
  if (doc.numPages !== 1) return doc.numPages > 1;
  return doc.getPage(1).then(() => true, (error: unknown) => {
    if (blamesFile(error)) return false;
    throw error;
  });
}

async function isLocked(doc: PDFDocumentProxy): Promise<boolean> {
  try {
    const { info } = await doc.getMetadata();
    return Boolean((info as { EncryptFilterName?: string | null }).EncryptFilterName);
  } catch {
    // An open file taken for locked can still be worked on. A locked one taken for open would come out garbled.
    return true;
  }
}

/** What `openDocument` was given back is opened as it is, only for a closer look. `file` is taken, and `how` is what pdf.js is to do otherwise. */
export async function openPlainly(file: Uint8Array, password: string | null, how: object, givenUp?: AbortSignal): Promise<Pick<OpenDocument, 'doc' | 'close'>> {
  const { task, close } = await load(file, password ?? '', true, givenUp, how);
  try {
    return { doc: await task.promise, close };
  } catch (error) {
    close();
    throw error;
  }
}

async function load(
  bytes: Uint8Array, password: string, enableXfa: boolean, givenUp?: AbortSignal, how?: object,
): Promise<{ task: PDFDocumentLoadingTask; heard: OwnWorker['heard']; close: () => void }> {
  // Where there are no workers, as in the unit tests, pdf.js does all of its work right here.
  const own = typeof Worker === 'undefined' ? null : await startWorker(how ? null : bytes, givenUp);
  // A worker has waited for this as well, so by now it is here.
  const { getDocument } = await loadPdfjs();
  const task = getDocument({
    ...folders(),
    worker: own?.worker,
    data: how ? bytes : bytes.slice(), // The worker takes ownership of the buffer it is given.
    password,
    // Without this pdf.js never says that a file is an XFA form, and draws the
    // "Please wait…" page such files carry for readers that cannot open them.
    enableXfa,
    ...how,
  });
  return { task, heard: own?.heard ?? [], close: () => void (own ? own.end(task) : task.destroy()) };
}
