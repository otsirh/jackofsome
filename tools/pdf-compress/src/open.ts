import { openDocument } from '@handy/pdf';

/** A file that is known to be a PDF this tool can work on. */
export interface Opened {
  file: File;
  /** Empty if the file opens without one. */
  password: string;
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
    return { file, password, pages: doc.numPages, digitallySigned: Boolean(signatures?.length) };
  } finally {
    close();
  }
}
