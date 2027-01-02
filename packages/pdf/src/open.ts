import type { PDFDocument } from '@cantoo/pdf-lib';
import { FileError, isWordType, LoadError, orNoRoom, PackageError, readBytes, realType, untilHere, type FileFailure } from '@jackofsome/kit';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { blamesFile, lacksRoom } from './blame.ts';
import type { PageRef } from './page-tree.ts';
import { spellings } from './password.ts';
import { loadPdfjs } from './pdfjs.ts';
import { watch } from './whole.ts';
import { folders, startWorker, type FreeWorker, type OwnWorker } from './worker.ts';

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
   * The file that is shown, and whatever is made of it has to be made of these. It is the original, except if its form or
   * its list of pages kept pdf.js from showing all of it: then that is mended.
   */
  bytes: Uint8Array;
  /** Whether pdf.js did not get to all pages of the original, so that they are listed anew. See `mendList`. */
  isRelisted: boolean;
  /** Whether some of its pages are missing: they are not in the file, or cannot be read. The tools have to say so. */
  lacksPages: boolean;
  /**
   * The password that unlocked the file, as `load` from `@jackofsome/pdf/write` is to be given it:
   * not what was typed, but the one of its `spellings` that the file is locked with. Empty if the
   * file is locked only against changes and opens without one, null if it is not locked.
   */
  password: string | null;
  /** What was heard so far from the worker that reads it. `isReadWhole` goes by it. */
  heard: OwnWorker['heard'];
  close: () => void;
  /** Closes it too, and gives back its worker, if there is one to be had, so that another document can be opened `again` in there. */
  leave: () => Promise<FreeWorker | null>;
  /**
   * Opens it once more as it was, also after it was closed, for a tool that has more documents than can be open at a time.
   * Nobody is asked for the password again, and nothing of the site that has been here is waited for. Given up with the signal.
   * With `instead`, that one is closed first.
   */
  again: (givenUp?: AbortSignal, instead?: Promise<Reopened>) => Promise<Reopened>;
}

export type Reopened = Pick<OpenDocument, 'doc' | 'close' | 'leave'>;

/** An open document of which more is still to be found out. `lang` is the language that the site had when its worker began. */
type Opened = Omit<OpenDocument, 'again'> & Pick<Partial<OwnWorker>, 'lang'>;

/** What it takes to open a document once more as it was. Of the one that was open nothing is in here: it is to go when it is closed. */
type Known = Pick<Opened, 'bytes' | 'password' | 'lang'> & {
  /** Whether one page is in several places of the list. Of such a file pdf.js finds the later ones only once it has been asked for all before them. */
  repeats: boolean;
};

/** What any error on the way to an open file comes to. A file is called damaged only if pdf.js has said so. */
export function whyNotOpened(error: unknown): OpenFailure {
  // What it takes to open a file is waited for, so this should not get here. If it does, nobody is to blame.
  if (error instanceof LoadError) return 'missing';
  if (error instanceof OpenError || error instanceof FileError) return error.reason;
  // The sentence for `invalid` says that it may be another kind of file, and this one surely is.
  if (error instanceof PackageError) return 'invalid';
  return blamesFile(error) ? 'invalid' : 'browser';
}

/** The same error, unless nothing but the browser is to blame for it, and the file has so many bytes that it must be about those. */
export const orTooLarge = (error: unknown, size: number): unknown => (whyNotOpened(error) === 'browser' ? orNoRoom(error, size) : error);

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
export function openDocument(bytes: Uint8Array, typed = '', givenUp?: AbortSignal): Promise<OpenDocument> {
  return open(bytes, typed, givenUp).catch((error: unknown) => {
    throw givenUp?.aborted ? error : orTooLarge(error, bytes.length);
  });
}

async function open(bytes: Uint8Array, typed: string, givenUp?: AbortSignal): Promise<OpenDocument> {
  const untried = spellings(typed);
  let password = untried.shift()!;
  const { task, heard, lang, close, leave } = await load(bytes, password, true, givenUp);
  let letGo = close;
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
    const original = { doc, bytes, password: (await isLocked(doc)) ? password : null, isRelisted: false, lacksPages: false, heard, lang, close, leave };
    const opened = (await findsPages(doc)) ? original : await withPagesListed(original, givenUp);
    letGo = opened.close;
    if (!(await hasPages(opened.doc))) throw new OpenError('no-pages');
    const repeats = await repeatsPages(opened.doc);
    // pdf.js reads the whole form before it draws the first page with something on it, and remembers what it has read. If it
    // cannot, all such pages are lost.
    const readable = await opened.doc.getFieldObjects().then(() => opened, () => withFormMended(opened, givenUp));
    const known = { bytes: readable.bytes, password: readable.password, lang, repeats };
    return { ...watched(readable, known, givenUp), again: reopener(known) };
  } catch (error) {
    letGo();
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

/** The same file with a list of all pages that are in it. If none can be made, it is shown as far as pdf.js gets. */
async function withPagesListed(opened: Opened, givenUp?: AbortSignal): Promise<Opened> {
  const { mendList } = await untilHere(() => import('./lost-pages.ts'), givenUp);
  const mended = await mendList(opened.bytes, opened.password, givenUp).catch(() => null);
  return mended ? inPlaceOf(opened, { ...mended, isRelisted: true }, async () => {}, givenUp) : opened;
}

/** The same file with a form that pdf.js can read. If there is no mending it, the file is shown as it is, and the pages say that they cannot be. */
async function withFormMended(opened: Opened, givenUp?: AbortSignal): Promise<Opened> {
  const { mendForm } = await untilHere(() => import('./odd-form.ts'), givenUp);
  const bytes = await mendForm(opened.bytes, opened.password, givenUp).catch(() => null);
  return bytes ? inPlaceOf(opened, { bytes }, (doc) => doc.getFieldObjects(), givenUp) : opened;
}

/** Opens what was mended, and closes what is open. That stays only if pdf.js cannot open the other one, or not do this with it. */
async function inPlaceOf(
  opened: Opened, mended: Partial<Opened> & { bytes: Uint8Array }, use: (doc: PDFDocumentProxy) => Promise<unknown>, givenUp?: AbortSignal,
): Promise<Opened> {
  const { task, heard, close, leave } = await load(mended.bytes, '', true, givenUp);
  try {
    const doc = await task.promise;
    await use(doc);
    opened.close();
    return { ...opened, ...mended, doc, heard, close, leave };
  } catch {
    close();
    return opened;
  }
}

/** Another copy of what is open, or was. Nothing in it has to be mended, or can be. */
async function openAgain(
  { bytes, password, lang, repeats }: Known, givenUp?: AbortSignal, free?: FreeWorker | null,
): Promise<Reopened & Pick<OpenDocument, 'heard'>> {
  const { task, heard, close, leave } = await load(bytes, password ?? '', true, givenUp, { lang, free });
  try {
    const doc = await task.promise;
    if (repeats) await findsPages(doc);
    // pdf.js reads the form together with the first page that has something on it. What it says of the form is not about that page.
    await doc.getFieldObjects().catch(() => {});
    return { doc, heard, close, leave };
  } catch (error) {
    close();
    throw error;
  }
}

/** Apart from `openDocument`, where what opens a document again would hold on to the one that is closed. */
const reopener = (known: Known): OpenDocument['again'] => async (givenUp, instead) => {
  const free = await instead?.then(({ leave }) => leave()).catch(() => null);
  return watched(await openAgain(known, givenUp, free), known, givenUp);
};

/** Has `isReadWhole` know the pages of an open document, for as long as it is open. */
function watched<T extends Reopened & Pick<OpenDocument, 'heard'>>(opened: T, known: Known, givenUp?: AbortSignal): T {
  const unwatch = watch(opened, (givenUp) => openAgain(known, givenUp));
  givenUp?.addEventListener('abort', unwatch);
  const stop = () => {
    givenUp?.removeEventListener('abort', unwatch);
    unwatch();
  };
  return {
    ...opened,
    close() {
      stop();
      opened.close();
    },
    leave() {
      stop();
      return opened.leave();
    },
  };
}

/**
 * Fails if the file cannot be saved. pdf.js, which shows it, forgives more than pdf-lib, which writes it, and that has
 * to come out before anybody works on the file, not after. `pages` are the ones that are shown, if all of them can be.
 * Gives back what pdf-lib has read, for a look at it and not to be saved.
 */
export async function checkSaving(bytes: Uint8Array, password: string | null, pages?: PageRef[], givenUp?: AbortSignal): Promise<PDFDocument> {
  const writing = await untilHere(() => import('./write.ts'), givenUp);
  return writing.load(bytes, password, { pages, givenUp, leavesPictures: true }).catch(async (cause: unknown) => {
    // By now this browser has read the file, so it is the file, whatever kind of error pdf-lib ends with. Except if the
    // browser has no room for it.
    throw lacksRoom(cause) ? orNoRoom(new OpenError('browser', { cause }), bytes.length) : new OpenError(await faultIn(bytes, givenUp), { cause });
  });
}

/**
 * Whether pdf.js gets to every page, and each is an object of the file. If the first one is missing, it may give an empty
 * page in its place that is none, and say nothing. A page that it has given it keeps, so whoever asks for them next does not
 * have to wait for them again.
 */
async function findsPages(doc: PDFDocumentProxy): Promise<boolean> {
  // One after another: asked for all of them at once, it does not find a page that is listed twice.
  for (let number = 1; number <= doc.numPages; number++) {
    if (await doc.getPage(number).then(({ ref }) => !ref, blamesFile)) return false;
  }
  return true;
}

/** To be asked while the document is open: to a question about one that is closed, pdf.js never has an answer. */
async function repeatsPages(doc: PDFDocumentProxy): Promise<boolean> {
  const met = new Set<number>();
  for (let number = 1; number <= doc.numPages; number++) {
    const ref = await doc.getPage(number).then((page) => page.ref as PageRef, () => null);
    if (ref && met.has(ref.num)) return true;
    if (ref) met.add(ref.num);
  }
  return false;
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
  const { task, close } = await load(file, password ?? '', true, givenUp, { how });
  try {
    return { doc: await task.promise, close };
  } catch (error) {
    close();
    throw error;
  }
}

/** `before` is for a document that has been open before: what the site was in then, or what pdf.js is to do otherwise, and then `bytes` is taken. */
async function load(
  bytes: Uint8Array, password: string, enableXfa: boolean, givenUp?: AbortSignal, before?: { lang?: string; free?: FreeWorker | null; how?: object },
): Promise<Pick<Opened, 'heard' | 'lang' | 'close' | 'leave'> & { task: PDFDocumentLoadingTask }> {
  // Where there are no workers, as in the unit tests, pdf.js does all of its work right here.
  const own = typeof Worker === 'undefined' ? null : await startWorker(before ? null : bytes, givenUp, before?.lang, before?.free);
  // A worker has waited for this as well, so by now it is here.
  const { getDocument } = await loadPdfjs();
  const task = getDocument({
    ...folders(),
    worker: own?.worker,
    data: before?.how ? bytes : bytes.slice(), // The worker takes ownership of the buffer it is given.
    password,
    // Without this pdf.js never says that a file is an XFA form, and draws the
    // "Please wait…" page such files carry for readers that cannot open them.
    enableXfa,
    ...before?.how,
  });
  return {
    task, heard: own?.heard ?? [], lang: own?.lang,
    close: () => void (own ? own.end(task) : task.destroy()),
    leave: async () => (own ? own.leave(task) : task.destroy().then(() => null)),
  };
}
