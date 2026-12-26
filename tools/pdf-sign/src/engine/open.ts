import { untilHere } from '@jackofsome/kit';
import { checkSaving, coverOf, OpenError, openFile, openPlainly, whyNotOpened, type Cover } from '@jackofsome/pdf';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { drawnAnew, findOn, readPage, type FieldTypes } from './read.ts';
import type { FieldValue, FieldValues, PageInfo, Widget, WrittenField } from './types.ts';

export interface OpenedPdf {
  fileName: string;
  /** The original, but for names and a list of pages that kept it from being shown. The export starts from it, not from what is on screen. */
  bytes: Uint8Array;
  /** The one that the file came with. Null if it was not locked. Empty if it was locked only against changes and opened without one. */
  password: string | null;
  doc: PDFDocumentProxy;
  pages: PageInfo[];
  widgets: Widget[];
  values: FieldValues;
  /** What is drawn anew in the file as soon as a field is changed. */
  redrawn: WrittenField[];
  /** Some of its pages are missing, and the new file will not have them either. */
  lacksPages: boolean;
  /** It carries digital signatures, which any change invalidates. */
  digitallySigned: boolean;
  /** Set if its page is only a cover, and what it is about is attached to it. */
  cover: Cover | null;
  /** Some fields are computed by scripts, which are not run here. */
  hasCalculations: boolean;
  close: () => void;
}

/** Whatever it waits for is given up with the signal. */
export async function openPdf(file: File, typed = '', givenUp?: AbortSignal): Promise<OpenedPdf> {
  const { doc, bytes, password, lacksPages, close } = await openFile(file, typed, givenUp);
  try {
    const contents = await read(doc);
    const written = await checkSaving(bytes, password, contents.pages.map(({ ref }) => ref), givenUp);
    const { isSigned } = await untilHere(() => import('@jackofsome/pdf/signatures'), givenUp);
    const digitallySigned = isSigned(written);
    if (digitallySigned && contents.widgets.some(({ kind }) => kind === 'signature')) {
      const { isSignedIn } = await untilHere(() => import('./closer-look.ts'), givenUp);
      // A signed field shows its signature, and nobody is asked to sign there. Others may still have to sign in theirs.
      contents.widgets = contents.widgets.filter((widget) => widget.kind !== 'signature' || !isSignedIn(written, widget));
    }
    // Seldom needed, and it takes a library of its own, so it is fetched only then. If it cannot be told, the buttons stay
    // as pdf.js has them.
    await findOn(contents, () => untilHere(() => import('./closer-look.ts'), givenUp).then(({ readStates }) => readStates(bytes, password))).catch(() => {});
    return { fileName: file.name, bytes, password, doc, lacksPages, ...contents, digitallySigned, cover: await coverOf(doc, () => written, givenUp), close };
  } catch (error) {
    close();
    throw new OpenError(whyNotOpened(error), { cause: error });
  }
}

/**
 * Opens the finished file for a look at it. All that was added is in there. What else a page needs of the site is not waited
 * for: the connection may be gone by now.
 */
export const openFinished: typeof openPlainly = async (file, password, how) => {
  const opening = new AbortController();
  const opened = await openPlainly(file, password, how, opening.signal);
  opening.abort();
  return opened;
};

async function read(doc: PDFDocumentProxy) {
  const passwords = new Set<string>();
  let contents = await readPages(doc, passwords);
  // The mark is about the field as a whole, but some files have it on one of its places only, and that can be the last one.
  if (passwords.size > 0) contents = await readPages(doc, passwords);
  const calculated = await doc.getCalculationOrderIds();
  return { ...contents, hasCalculations: Boolean(calculated?.length) };
}

/** For `passwords` see `readPage()`. */
async function readPages(doc: PDFDocumentProxy, passwords: Set<string>) {
  const pages: PageInfo[] = [];
  const widgets: Widget[] = [];
  const values: Record<string, FieldValue> = {};
  const written: WrittenField[] = [];
  const types: FieldTypes = new Map();
  for (let index = 0; index < doc.numPages; index++) {
    pages.push(await readPage(await doc.getPage(index + 1), index, widgets, values, written, types, passwords));
  }
  return { pages, widgets, values, redrawn: drawnAnew(written) };
}
