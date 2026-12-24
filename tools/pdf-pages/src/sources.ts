import { fileType, freeCanvas, isWordFile } from '@handy/kit';
import { openDocument, OpenError } from '@handy/pdf';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { SourceData } from './engine/assemble.ts';

interface Common {
  id: string;
  name: string;
  pageCount: number;
  data: SourceData;
  close: () => void;
}

export type Source = Common & (
  | { kind: 'pdf'; doc: PDFDocumentProxy; digitallySigned: boolean }
  | { kind: 'image'; url: string }
);

export type AddFailure = 'word' | 'xfa' | 'invalid' | 'image';

export class AddError extends Error {
  constructor(readonly reason: AddFailure, options?: ErrorOptions) {
    super(reason, options);
  }
}

/** Asks the user for a file's password. Null when they give up on the file. */
export type AskPassword = (name: string, wrong: boolean) => Promise<string | null>;

/** Null when the user cancelled the password. */
export async function readSource(file: File, askPassword: AskPassword): Promise<Source | null> {
  if (isWordFile(file)) throw new AddError('word');
  if (fileType(file).startsWith('image/')) return readImage(file);

  const bytes = new Uint8Array(await file.arrayBuffer());
  let password = '';
  while (true) {
    try {
      const { doc, close } = await openDocument(bytes, password);
      const signatures = await doc.getSignatures();
      return {
        id: crypto.randomUUID(), kind: 'pdf', name: file.name, pageCount: doc.numPages, doc, close,
        digitallySigned: Boolean(signatures?.length), data: { kind: 'pdf', bytes, password },
      };
    } catch (error) {
      const reason = error instanceof OpenError ? error.reason : 'invalid';
      if (reason === 'xfa' || reason === 'invalid') throw new AddError(reason, { cause: error });
      const answer = await askPassword(file.name, reason === 'wrong-password');
      if (answer === null) return null;
      password = answer;
    }
  }
}

/** About 190 dots per inch on A4: small print stays readable and ten photos still fit in an email. */
const LONGEST_SIDE = 2200;

/** Redrawing turns the photo the right way up, makes it smaller and drops the camera's data, such as location. */
async function readImage(file: File): Promise<Source> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    const width = (canvas.width = Math.max(1, Math.round(bitmap.width * scale)));
    const height = (canvas.height = Math.max(1, Math.round(bitmap.height * scale)));
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#fff'; // JPEG has no transparency.
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    // Photos come many at a time, and each would hold its canvas until the browser got round to it.
    freeCanvas(canvas);
    if (!blob) throw new Error('The browser could not encode the image');
    const url = URL.createObjectURL(blob);
    return {
      id: crypto.randomUUID(), kind: 'image', name: file.name, pageCount: 1, url, close: () => URL.revokeObjectURL(url),
      data: { kind: 'image', bytes: new Uint8Array(await blob.arrayBuffer()), width, height },
    };
  } catch (error) {
    throw new AddError('image', { cause: error });
  }
}
