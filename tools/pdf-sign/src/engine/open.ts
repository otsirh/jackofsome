import { untilHere } from '@jackofsome/kit';
import { checkSaving, coverOf, OpenError, openFile, openPlainly, orTooLarge, whyNotOpened, type Cover } from '@jackofsome/pdf';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { drawnAnew, findOn, readPage, type Aside } from './read.ts';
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
  /** What only the scripts of the form can fill in, because nobody is to write there, or sees it. Empty if it has no scripts. */
  aside: Widget[];
  values: FieldValues;
  /** What is drawn anew in the file as soon as a field is changed. */
  redrawn: WrittenField[];
  /** Some of its pages are missing, and the new file will not have them either. */
  lacksPages: boolean;
  /** It carries digital signatures, which any change invalidates. */
  digitallySigned: boolean;
  /** Set if its page is only a cover, and what it is about is attached to it. */
  cover: Cover | null;
  /** The form has scripts. What they do says `form-scripts.ts`. */
  hasScripts: boolean;
  close: () => void;
}

/** Whatever it waits for is given up with the signal. */
export async function openPdf(file: File, typed = '', givenUp?: AbortSignal): Promise<OpenedPdf> {
  const { doc, bytes, password, lacksPages, close } = await openFile(file, typed, givenUp);
  try {
    const passwords = new Set<string>();
    let contents = await read(doc, passwords);
    const written = await checkSaving(bytes, password, contents.pages.map(({ ref }) => ref), givenUp);
    const places = [...contents.widgets, ...contents.aside, ...contents.redrawn];
    if (new Set(places.map(({ id }) => id)).size > new Set(places.map(({ field }) => field)).size) {
      const { tellApart } = await untilHere(() => import('./closer-look.ts'), givenUp);
      const apart = tellApart(written, places);
      if (apart.size > 0) contents = { ...contents, ...await readPages(doc, passwords, apart) };
    }
    if (contents.widgets.length > 0) {
      // Without this the fields are called by their names, as pdf.js does it. That is no reason not to open the file.
      const closer = await untilHere(() => import('./closer-look.ts'), givenUp).catch(() => undefined);
      const named = (widget: Widget) => ({
        ...widget, label: closer?.hintOf(written, widget) ?? widget.label,
        ...(widget.kind === 'text' && { fontSize: closer?.sizeAsked(written, widget) ?? widget.fontSize }),
      });
      contents.widgets = contents.widgets.map(named);
      contents.aside = contents.aside.map(named);
      for (const widget of contents.widgets) contents.values[widget.field] ||= closer?.longTextIn(written, widget) ?? contents.values[widget.field]!;
    }
    const { isSigned } = await untilHere(() => import('@jackofsome/pdf/signatures'), givenUp);
    const digitallySigned = isSigned(written);
    if (digitallySigned && contents.widgets.some(({ kind }) => kind === 'signature')) {
      const { isSignedIn } = await untilHere(() => import('./closer-look.ts'), givenUp);
      // A signed field shows its signature, and nobody is asked to sign there. Others may still have to sign in theirs.
      contents.widgets = contents.widgets.filter((widget) => widget.kind !== 'signature' || !isSignedIn(written, widget));
    }
    // If it cannot be told, the buttons stay as pdf.js has them.
    await findOn(contents, () => untilHere(() => import('./closer-look.ts'), givenUp).then(({ readStates }) => readStates(written))).catch(() => {});
    return { fileName: file.name, bytes, password, doc, lacksPages, ...contents, digitallySigned, cover: await coverOf(doc, () => written, givenUp), close };
  } catch (error) {
    close();
    throw new OpenError(whyNotOpened(orTooLarge(error, bytes.length)), { cause: error });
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

/** For `passwords` and `apart` see `readPage()`. */
async function read(doc: PDFDocumentProxy, passwords: Set<string>) {
  let contents = await readPages(doc, passwords);
  // The mark is about the field as a whole, but some files have it on one of its places only, and that can be the last one.
  if (passwords.size > 0) contents = await readPages(doc, passwords);
  return contents;
}

async function readPages(doc: PDFDocumentProxy, passwords: Set<string>, apart?: ReadonlyMap<string, string>) {
  const pages: PageInfo[] = [];
  const widgets: Widget[] = [];
  const values: Record<string, FieldValue> = {};
  const written: WrittenField[] = [];
  const aside: Aside = { widgets: [], values: {}, hasScripts: false };
  const known = { keys: new Map<string, string>(), passwords, apart, layers: await doc.getOptionalContentConfig(), aside };
  for (let index = 0; index < doc.numPages; index++) {
    pages.push(await readPage(await doc.getPage(index + 1), index, widgets, values, written, known));
  }
  // A form can also have some that run only when it is opened, and write the day into it.
  const hasScripts = aside.hasScripts || (widgets.length + aside.widgets.length > 0 && Boolean((await doc.getJSActions())?.size));
  const withScripts = hasScripts ? { aside: aside.widgets, values: { ...aside.values, ...values } } : { aside: [], values };
  return { pages, widgets, ...withScripts, hasScripts, redrawn: drawnAnew(written) };
}
