import { toolAssetUrl } from '@handy/kit';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { readPage } from './read.ts';
import type { FieldValues, PageInfo, Widget } from './types.ts';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface OpenedPdf {
  fileName: string;
  /** The untouched original. The export starts from it, not from what is on screen. */
  bytes: Uint8Array;
  password: string;
  doc: pdfjs.PDFDocumentProxy;
  pages: PageInfo[];
  widgets: Widget[];
  values: FieldValues;
  /** It carries digital signatures, which any change invalidates. */
  digitallySigned: boolean;
  /** Some fields are computed by scripts, which are not run here. */
  hasCalculations: boolean;
  close: () => void;
}

export type OpenFailure = 'password' | 'wrong-password' | 'xfa' | 'invalid';

export class OpenError extends Error {
  constructor(readonly reason: OpenFailure, options?: ErrorOptions) {
    super(reason, options);
  }
}

export async function openPdf(file: File, password = ''): Promise<OpenedPdf> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const asset = (folder: string) => toolAssetUrl('pdf-sign', `${folder}/`);
  const task = pdfjs.getDocument({
    data: bytes.slice(), // The worker takes ownership of the buffer it is given.
    password,
    cMapUrl: asset('cmaps'),
    standardFontDataUrl: asset('standard_fonts'),
    wasmUrl: asset('wasm'),
    iccUrl: asset('iccs'),
  });

  try {
    const doc = await task.promise;
    if (doc.isPureXfa) throw new OpenError('xfa');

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
      close: () => void task.destroy(),
    };
  } catch (error) {
    void task.destroy();
    if (error instanceof OpenError) throw error;
    if (error instanceof pdfjs.PasswordException) {
      throw new OpenError(password ? 'wrong-password' : 'password', { cause: error });
    }
    throw new OpenError('invalid', { cause: error });
  }
}
