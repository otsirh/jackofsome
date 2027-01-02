import { PDFArray, PDFDict, PDFHexString, PDFInvalidObject, PDFName, PDFString, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { load, save } from './write.ts';

const name = PDFName.of;
const entry = (part: PDFObject | undefined, key: string) => (part instanceof PDFDict ? part.lookup(name(key)) : undefined);

/** Takes the name of a field away if it is anything but a text. It is as good as none then, except that pdf.js fails at it. */
export function dropOddName(field: PDFDict): void {
  if (![PDFString, PDFHexString].some((kind) => entry(field, 'T') instanceof kind)) field.delete(name('T'));
}

/** Does that with every field of the form. Gives whether all of the form could be read. */
function dropOddNames(doc: PDFDocument): boolean {
  // Only what belongs to the form, because elsewhere the same letter stands for other things, such as the fields that an
  // action hides. The set grows on the way: from its list to the fields, and from each part to those above and below it.
  const parts = new Set([entry(entry(doc.catalog, 'AcroForm'), 'Fields')]);
  for (const part of parts) {
    if (part instanceof PDFArray) part.asArray().forEach((_, index) => parts.add(part.lookup(index)));
    if (!(part instanceof PDFDict)) continue;
    parts.add(entry(part, 'Parent')).add(entry(part, 'Kids'));
    dropOddName(part);
  }
  return ![...parts].some((part) => part instanceof PDFInvalidObject);
}

/**
 * Opens a file as `load` does, and with a form that pdf.js can read. If it cannot, it gives up on every page that has a field
 * or a note, and does not even draw it. That happens if the name of a field is no text, or if a field is not where the file
 * says. What this gives back has none of these names, and every object in its place.
 */
export async function loadMended(bytes: Uint8Array, password: string | null, givenUp?: AbortSignal): Promise<PDFDocument> {
  const doc = await load(bytes, password, { givenUp });
  if (dropOddNames(doc)) return doc;
  // The list of contents leads astray. If that kept it from a page, pdf.js would look through the file. For a field it does not.
  const found = await load(bytes, password, { isListWrong: true, givenUp }).catch(() => null);
  return found && dropOddNames(found) ? found : doc;
}

/** A copy of such a file. It takes a library that opening a file can do without, so this is fetched only if a file needs it. */
export async function mendForm(bytes: Uint8Array, password: string | null, givenUp?: AbortSignal): Promise<Uint8Array> {
  return save(await loadMended(bytes, password, givenUp));
}
