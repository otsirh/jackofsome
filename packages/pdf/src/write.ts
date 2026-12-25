import {
  PDFArray, PDFDict, PDFDocument, PDFInvalidObject, PDFRef, PDFStream,
  type LoadOptions, type PDFObject, type SaveOptions,
} from '@cantoo/pdf-lib';

/**
 * Opens a file with pdf-lib, to change it and write it again. The password is the one that
 * `openDocument` gives back, null for a file that is not locked. pdf-lib cannot tell that by
 * itself: it goes by every list of contents in the file, also by an old one that a program left
 * in when it unlocked the file, and so takes such a file for locked.
 */
export async function load(bytes: Uint8Array, password: string | null, options: Pick<LoadOptions, 'parseSpeed'> = {}): Promise<PDFDocument> {
  const asItIs = { ...options, ignoreEncryption: true, updateMetadata: false };
  if (password === null) {
    const doc = await PDFDocument.load(bytes, asItIs);
    // What the old list said is not passed on: the new file would say that it is locked, and nothing in it is.
    delete doc.context.trailerInfo.Encrypt;
    return doc;
  }
  const doc = await PDFDocument.load(bytes, { ...asItIs, password });
  // A packed list of contents is lost when pdf-lib unlocks the file, and with it where the title,
  // the author and the dates are. The list itself is never locked, so it is read from the file as it came.
  doc.context.trailerInfo.Info ??= (await PDFDocument.load(bytes, asItIs)).context.trailerInfo.Info;
  return doc;
}

/**
 * Writes the document out, without what nothing in it points to any more. Form fields keep the
 * look they have: left to itself, pdf-lib draws some of them anew in a font with Latin letters only.
 */
export async function save(doc: PDFDocument, options: Omit<SaveOptions, 'updateFieldAppearances'> = {}): Promise<Uint8Array> {
  // Fonts and pictures wait until now to be put in. They go in first, or the sweep would take what only they point to.
  await doc.flush();
  sweep(doc);
  return doc.save({ ...options, updateFieldAppearances: false });
}

/** A reference as it is written in a file: two numbers and an R. */
const WRITTEN = /(\d+)\s+(\d+)\s+R/g;

/**
 * Lets go of everything that nothing in the document points to any more. A program that takes
 * a page out often leaves its pictures in the file, and so does every change that was saved
 * on top of the file instead of into it. No reader shows any of that, but pdf-lib writes it out
 * again with the rest. Among it is the old list of contents of a locked file, which says that
 * the file is locked: left in, it makes pdf-lib take the new file for a locked one.
 */
function sweep(doc: PDFDocument): void {
  const { context } = doc;
  const { Root, Info, Encrypt, ID } = context.trailerInfo;
  const reached = new Set<PDFRef>();
  const open: (PDFObject | undefined)[] = [Root, Info, Encrypt, ID];
  while (open.length > 0) {
    const object = open.pop();
    if (object instanceof PDFRef) {
      if (reached.has(object)) continue;
      reached.add(object);
      open.push(context.lookup(object));
    } else if (object instanceof PDFDict) {
      for (const value of object.values()) open.push(value);
    } else if (object instanceof PDFArray) {
      for (const value of object.asArray()) open.push(value);
    } else if (object instanceof PDFStream) {
      open.push(object.dict);
    } else if (object instanceof PDFInvalidObject) {
      // It could not be read, so what it points to is looked for in its bytes: better an object too many than one too few.
      const bytes = new Uint8Array(object.sizeInBytes());
      object.copyBytesInto(bytes, 0);
      for (const [, number, generation] of new TextDecoder('latin1').decode(bytes).matchAll(WRITTEN)) open.push(PDFRef.of(Number(number), Number(generation)));
    }
  }
  for (const [ref] of context.enumerateIndirectObjects()) {
    if (!reached.has(ref)) context.delete(ref);
  }
}
