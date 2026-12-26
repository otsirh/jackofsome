import { untilHere } from '@jackofsome/kit';
import { checkSaving, openDocument, OpenError, openFile, whyNotOpened } from '@jackofsome/pdf';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { drawnAnew, readPage } from './read.ts';
import type { ButtonWidget, FieldValue, FieldValues, PageInfo, Widget, WrittenField } from './types.ts';

export interface OpenedPdf {
  fileName: string;
  /** The original, but for names that kept it from being shown. The export starts from it, not from what is on screen. */
  bytes: Uint8Array;
  /** The one that the file came with. Null if it was not locked. Empty if it was locked only against changes and opened without one. */
  password: string | null;
  doc: PDFDocumentProxy;
  pages: PageInfo[];
  widgets: Widget[];
  values: FieldValues;
  /** What is drawn anew in the file as soon as a field is changed. */
  redrawn: WrittenField[];
  /** It carries digital signatures, which any change invalidates. */
  digitallySigned: boolean;
  /** Some fields are computed by scripts, which are not run here. */
  hasCalculations: boolean;
  close: () => void;
}

/** Seldom needed, and it takes a library of its own, so it is fetched only then. */
const closerLook = () => untilHere(() => import('./closer-look.ts'));

export async function openPdf(file: File, typed = ''): Promise<OpenedPdf> {
  const { password, ...opened } = await openFile(file, typed);
  let { bytes, doc, close } = opened;
  try {
    const contents = await read(doc).catch(async (error: unknown) => {
      const copy = await closerLook().then(({ withoutOddNames }) => withoutOddNames(bytes, password)).catch(() => undefined);
      if (!copy) throw error;
      close();
      // It has to be saved the way it is shown.
      bytes = copy;
      ({ doc, close } = await openDocument(bytes));
      return read(doc);
    });
    await checkSaving(bytes, password, contents.pages.map(({ ref }) => ref));
    // If it cannot be told, the buttons stay as pdf.js has them.
    await findOn(contents, () => closerLook().then(({ readStates }) => readStates(bytes, password))).catch(() => {});
    return { fileName: file.name, bytes, password, doc, ...contents, close };
  } catch (error) {
    close();
    throw new OpenError(whyNotOpened(error), { cause: error });
  }
}

async function read(doc: PDFDocumentProxy) {
  const pages: PageInfo[] = [];
  const widgets: Widget[] = [];
  const values: Record<string, FieldValue> = {};
  const written: WrittenField[] = [];
  for (let index = 0; index < doc.numPages; index++) {
    pages.push(await readPage(await doc.getPage(index + 1), index, widgets, values, written));
  }
  const [signatures, calculated] = await Promise.all([doc.getSignatures(), doc.getCalculationOrderIds()]);
  return {
    pages, widgets, values, redrawn: drawnAnew(written), digitallySigned: Boolean(signatures?.length), hasCalculations: Boolean(calculated?.length),
  };
}

/**
 * Finds the radio button that is on where pdf.js does not know. It goes by a value alone, and takes
 * that from the object above the button. But buttons can exclude each other and still stand for the
 * same, and then the value fits all of them. And one can be a field of its own below another one,
 * whose value is not about it. In both cases the drawing that the file shows for each of them tells.
 */
async function findOn(
  { widgets, values }: Awaited<ReturnType<typeof read>>, readStates: () => Promise<(button: Widget) => boolean>,
): Promise<void> {
  const buttons = widgets.filter((widget): widget is ButtonWidget => widget.kind === 'radio' && !widget.inUnison);
  const unclear = buttons.flatMap((button) => {
    const group = buttons.filter(({ field }) => field === button.field);
    if (values[button.field] !== button.id) return group.length === 1 ? [group] : [];
    const alike = group.filter(({ onValue }) => onValue === button.onValue);
    return alike.length > 1 ? [alike] : [];
  });
  if (unclear.length === 0) return;
  const isOn = await readStates();
  for (const group of unclear) {
    const on = group.find(isOn);
    if (on) values[on.field] = on.id;
  }
}
