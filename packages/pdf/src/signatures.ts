import { PDFArray, PDFDict, PDFName, PDFNumber, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';

const name = PDFName.of;
const entry = (part: PDFObject | undefined, key: string) => (part instanceof PDFDict ? part.lookup(name(key)) : undefined);
/** There is a signature, and not only the place for one. */
const isThere = (signature: PDFObject | undefined) => entry(signature, 'Contents') !== undefined;

/**
 * Whether somebody has signed the document with a certificate. That holds only for the file as it was then, so nothing can be
 * changed without breaking it. pdf.js tells of signatures too, but not of one that is in no field, as that of an author may be,
 * and only if the form says that there are any.
 */
export function isSigned({ catalog }: PDFDocument): boolean {
  if (isThere(entry(entry(catalog, 'Perms'), 'DocMDP'))) return true;
  // The set grows on the way, from the list of the fields to what is in each of them.
  const parts = new Set([entry(entry(catalog, 'AcroForm'), 'Fields')]);
  for (const part of parts) {
    if (part instanceof PDFArray) part.asArray().forEach((_, index) => parts.add(part.lookup(index)));
    // In no other field is there anything like it.
    else if (isThere(entry(part, 'V'))) return true;
    else parts.add(entry(part, 'Kids'));
  }
  return false;
}

/** The document may only be added to, or a signature in it would break. */
const ONLY_ADD = 2;

/**
 * Takes out of a document what holds only for the file that it came in. In many forms of authorities and banks the author allows
 * whoever opens them in Adobe Reader to save and to sign them there. That is a signature of the whole file as well (`UR3`, and `UR`
 * in the first years). Nobody sees it, but once it is broken, Adobe Reader tells everybody who opens the file that it was changed,
 * and to ask the author for the original. What the author or anybody else has signed in the usual way stays.
 */
export function dropVoid({ catalog }: PDFDocument): void {
  const permissions = entry(catalog, 'Perms');
  if (permissions instanceof PDFDict) for (const right of ['UR3', 'UR']) permissions.delete(name(right));
  if (!(permissions instanceof PDFDict) || permissions.keys().length === 0) catalog.delete(name('Perms'));
  // A program may ask the person whether the signatures are to be given up. By now there is nothing left to give up.
  const form = entry(catalog, 'AcroForm');
  const flags = entry(form, 'SigFlags');
  if (form instanceof PDFDict && flags instanceof PDFNumber) form.set(name('SigFlags'), PDFNumber.of(flags.asNumber() & ~ONLY_ADD));
}
