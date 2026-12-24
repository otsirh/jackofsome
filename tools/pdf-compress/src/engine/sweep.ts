import { PDFArray, PDFDict, PDFInvalidObject, PDFRef, PDFStream, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';

/** A reference as it is written in a file: two numbers and an R. */
const WRITTEN = /(\d+)\s+(\d+)\s+R/g;

/**
 * Lets go of everything that nothing in the document points to any more. A program that takes
 * a page out often leaves its pictures in the file, and so does every change that was saved
 * on top of the file instead of into it. No reader shows any of that, but it is written out
 * again with the rest. Among it is the old list of contents of a locked file, which says that
 * the file is locked: left in, it makes some programs take the new file for a locked one.
 */
export function sweep(doc: PDFDocument): void {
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
