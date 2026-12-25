import { toolAssetUrl, underPagePolicy } from '@jackofsome/kit';
// The legacy build. The default one needs a browser from the last few months and fails in any older one.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

export type OpenFailure = 'password' | 'wrong-password' | 'xfa' | 'invalid';

export class OpenError extends Error {
  constructor(readonly reason: OpenFailure, options?: ErrorOptions) {
    super(reason, options);
  }
}

export interface OpenDocument {
  doc: pdfjs.PDFDocumentProxy;
  /**
   * The password that unlocked the file. Empty if it is locked only against changes and opens
   * without one, null if it is not locked. This is what `load` from `@jackofsome/pdf/write` is to be given.
   */
  password: string | null;
  close: () => void;
}

/** Opens a PDF for reading and drawing. Every failure is an OpenError. */
export async function openDocument(bytes: Uint8Array, password = ''): Promise<OpenDocument> {
  const task = load(bytes, password, true);
  try {
    const doc = await task.promise;
    if (doc.isPureXfa) throw new OpenError('xfa');
    return { doc, password: (await isLocked(doc)) ? password : null, close: () => void task.destroy() };
  } catch (error) {
    void task.destroy();
    if (error instanceof OpenError) throw error;
    if (error instanceof pdfjs.PasswordException) {
      throw new OpenError(password ? 'wrong-password' : 'password', { cause: error });
    }
    // pdf.js reads an XFA form only in a file that is nothing else, and some of them it cannot
    // take. A file that opens once the form is left alone is such a form, and not a damaged file.
    const plain = load(bytes, password, false);
    const opens = await plain.promise.then(() => true, () => false);
    void plain.destroy();
    throw new OpenError(opens ? 'xfa' : 'invalid', { cause: error });
  }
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

function load(bytes: Uint8Array, password: string, enableXfa: boolean): pdfjs.PDFDocumentLoadingTask {
  // The worker is what reads a stranger's file, so the page's policy has to hold there too.
  pdfjs.GlobalWorkerOptions.workerSrc = underPagePolicy(workerUrl);
  const asset = (folder: string) => toolAssetUrl('pdf', `${folder}/`);
  return pdfjs.getDocument({
    data: bytes.slice(), // The worker takes ownership of the buffer it is given.
    password,
    // Without this pdf.js never says that a file is an XFA form, and draws the
    // "Please wait…" page such files carry for readers that cannot open them.
    enableXfa,
    cMapUrl: asset('cmaps'),
    standardFontDataUrl: asset('standard_fonts'),
    wasmUrl: asset('wasm'),
    iccUrl: asset('iccs'),
  });
}
