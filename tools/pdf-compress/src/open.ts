import { openDocument } from '@handy/pdf';

/** A file that is known to be a PDF this tool can work on. */
export interface Opened {
  file: File;
  /** Null if the file is not locked. Empty if it is locked only against changes and opens without one. */
  password: string | null;
  pages: number;
  digitallySigned: boolean;
}

/**
 * Finds out whether the file is a PDF that this password opens. Nothing of the file is kept:
 * it is read again for each new limit, so that it does not take memory twice in between.
 * A file that cannot be worked on fails with an OpenError that says why.
 */
export async function check(file: File, password: string): Promise<Opened> {
  const { doc, close } = await openDocument(new Uint8Array(await file.arrayBuffer()), password);
  try {
    const signatures = await doc.getSignatures();
    // The reader goes by the list of contents the file ends with, as every program that shows PDFs does.
    const { info } = await doc.getMetadata();
    const locked = Boolean((info as { EncryptFilterName?: string | null }).EncryptFilterName);
    return { file, password: locked ? password : null, pages: doc.numPages, digitallySigned: Boolean(signatures?.length) };
  } finally {
    close();
  }
}
