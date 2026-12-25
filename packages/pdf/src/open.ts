import { isWordType, realType } from '@jackofsome/kit';
// The legacy build. The default one needs a browser from the last few months and fails in any older one.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { spellings } from './password.ts';
import { folders, startWorker } from './worker.ts';

export type OpenFailure = 'password' | 'wrong-password' | 'xfa' | 'no-pages' | 'word' | 'invalid';

export class OpenError extends Error {
  constructor(readonly reason: OpenFailure, options?: ErrorOptions) {
    super(reason, options);
  }
}

export interface OpenDocument {
  doc: pdfjs.PDFDocumentProxy;
  /**
   * The password that unlocked the file, as `load` from `@jackofsome/pdf/write` is to be given it:
   * not what was typed, but the one of its `spellings` that the file is locked with. Empty if the
   * file is locked only against changes and opens without one, null if it is not locked.
   */
  password: string | null;
  close: () => void;
}

/**
 * Opens the file that a person has chosen, and goes by what is in it: a PDF may be called .docx, and a Word file .pdf.
 * `bytes` is the file as it came.
 */
export async function openFile(file: File, typed = ''): Promise<OpenDocument & { bytes: Uint8Array }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    return { ...(await openDocument(bytes, typed)), bytes };
  } catch (error) {
    // Many official forms are Word files, so the tools say what to do with one.
    const isWord = error instanceof OpenError && error.reason === 'invalid' && isWordType(await realType(file));
    throw isWord ? new OpenError('word', { cause: error }) : error;
  }
}

/**
 * Opens a PDF for reading and drawing. What is wrong with the file comes out as an OpenError. If it is a file of the site
 * that is missing, this waits for it, and so does whatever is asked of the document later. See `untilHere`.
 */
export async function openDocument(bytes: Uint8Array, typed = ''): Promise<OpenDocument> {
  const untried = spellings(typed);
  let password = untried.shift()!;
  const { task, close } = await load(bytes, password, true);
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
    return { doc, password: (await isLocked(doc)) ? password : null, close };
  } catch (error) {
    close();
    if (error instanceof OpenError) throw error;
    if (error instanceof pdfjs.PasswordException) {
      throw new OpenError(typed ? 'wrong-password' : 'password', { cause: error });
    }
    // pdf.js reads an XFA form only in a file that is nothing else, and some of them it cannot
    // take. A file that opens once the form is left alone is such a form, and not a damaged file.
    const plain = await load(bytes, password, false);
    const opens = await plain.task.promise.then(() => true, () => false);
    plain.close();
    throw new OpenError(opens ? 'xfa' : 'invalid', { cause: error });
  }
}

/**
 * pdf.js looks for the pages itself only in a file that says it has two or more. Below that it takes
 * the file's word: the one page may not be there, and pages that the file does not count are not
 * found. So the tools say that no pages were found, and not that there are none.
 */
async function hasPages(doc: pdfjs.PDFDocumentProxy): Promise<boolean> {
  return doc.numPages > 1 || doc.getPage(1).then(() => true, () => false);
}

async function isLocked(doc: pdfjs.PDFDocumentProxy): Promise<boolean> {
  try {
    const { info } = await doc.getMetadata();
    return Boolean((info as { EncryptFilterName?: string | null }).EncryptFilterName);
  } catch {
    // An open file taken for locked can still be worked on. A locked one taken for open would come out garbled.
    return true;
  }
}

async function load(bytes: Uint8Array, password: string, enableXfa: boolean): Promise<{ task: pdfjs.PDFDocumentLoadingTask; close: () => void }> {
  // Where there are no workers, as in the unit tests, pdf.js does all of its work right here.
  const own = typeof Worker === 'undefined' ? null : await startWorker(bytes);
  const task = pdfjs.getDocument({
    ...folders(),
    worker: own?.worker,
    data: bytes.slice(), // The worker takes ownership of the buffer it is given.
    password,
    // Without this pdf.js never says that a file is an XFA form, and draws the
    // "Please wait…" page such files carry for readers that cannot open them.
    enableXfa,
  });
  return { task, close: () => void (own ? own.end(task) : task.destroy()) };
}
