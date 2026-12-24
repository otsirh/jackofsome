import { toolAssetUrl } from '@handy/kit';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type OpenFailure = 'password' | 'wrong-password' | 'xfa' | 'invalid';

export class OpenError extends Error {
  constructor(readonly reason: OpenFailure, options?: ErrorOptions) {
    super(reason, options);
  }
}

export interface OpenDocument {
  doc: pdfjs.PDFDocumentProxy;
  close: () => void;
}

/** Opens a PDF for reading and drawing. Every failure is an OpenError. */
export async function openDocument(bytes: Uint8Array, password = ''): Promise<OpenDocument> {
  const asset = (folder: string) => toolAssetUrl('pdf', `${folder}/`);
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
    return { doc, close: () => void task.destroy() };
  } catch (error) {
    void task.destroy();
    if (error instanceof OpenError) throw error;
    if (error instanceof pdfjs.PasswordException) {
      throw new OpenError(password ? 'wrong-password' : 'password', { cause: error });
    }
    throw new OpenError('invalid', { cause: error });
  }
}
