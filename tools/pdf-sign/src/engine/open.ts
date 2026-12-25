import { openDocument, OpenError } from '@jackofsome/pdf';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readPage } from './read.ts';
import type { FieldValues, PageInfo, Widget } from './types.ts';

export interface OpenedPdf {
  fileName: string;
  /** The untouched original. The export starts from it, not from what is on screen. */
  bytes: Uint8Array;
  /** Null if the file is not locked. Empty if it is locked only against changes and opens without one. */
  password: string | null;
  doc: PDFDocumentProxy;
  pages: PageInfo[];
  widgets: Widget[];
  values: FieldValues;
  /** It carries digital signatures, which any change invalidates. */
  digitallySigned: boolean;
  /** Some fields are computed by scripts, which are not run here. */
  hasCalculations: boolean;
  close: () => void;
}

export async function openPdf(file: File, typed = ''): Promise<OpenedPdf> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { doc, password, close } = await openDocument(bytes, typed);
  try {
    const pages: PageInfo[] = [];
    const widgets: Widget[] = [];
    const values: Record<string, string | string[]> = {};
    for (let index = 0; index < doc.numPages; index++) {
      pages.push(await readPage(await doc.getPage(index + 1), index, widgets, values));
    }
    const [signatures, calculated] = await Promise.all([doc.getSignatures(), doc.getCalculationOrderIds()]);

    return {
      fileName: file.name,
      bytes,
      password,
      doc,
      pages,
      widgets,
      values,
      digitallySigned: Boolean(signatures?.length),
      hasCalculations: Boolean(calculated?.length),
      close,
    };
  } catch (error) {
    close();
    throw new OpenError('invalid', { cause: error });
  }
}
