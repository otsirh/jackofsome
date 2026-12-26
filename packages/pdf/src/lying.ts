import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { AnnotationMode } from './pdfjs.ts';

/** What pdf.js tells of something that lies on a page, such as a field or a stamp, as far as it matters here. */
export interface Note {
  id: string;
  /** Only a field has one: `Tx` for a text, `Ch` for a choice. */
  fieldType?: string;
  fieldValue?: string | string[] | null;
  /** The file says how to draw it. */
  hasAppearance: boolean;
}

/** For each page on which something has a look of its own. A long book can have thousands of links, and none of them has one. */
const lying = new WeakMap<PDFPageProxy, Promise<Note[]>>();

/**
 * What lies on a page, also what it does not show. This is read only once, and has to be before the page is drawn: pdf.js reads
 * a look for both, from one and the same place in the file. At the same time, each would miss what the other one has read,
 * and a field, for example, would come out empty. So whoever wants to know what lies on a page that is shown asks here.
 */
export function lyingOn(page: PDFPageProxy): Promise<Note[]> {
  const known = lying.get(page);
  if (known) return known;
  const notes: Promise<Note[]> = page.getAnnotations({ intent: 'any' });
  lying.set(page, notes);
  notes.then((all) => {
    if (!all.some(hasLook)) lying.delete(page);
  }, () => {});
  return notes;
}

export const hasLook = ({ hasAppearance }: Note) => hasAppearance;

/**
 * Has pdf.js draw what is filled in the fields of a page, also where the file has no drawing of it. Programs that fill in forms
 * leave that out at times. Preview draws the value then. pdf.js does so if the form asks for it, or if it is told the value
 * anew, so this tells it. The field would look empty otherwise.
 *
 * What is returned is the mode in which it goes by that. The page is to be drawn at once, before pdf.js is told of another one:
 * it goes by all that it was told until then, and if that is not the same as the last time, it reads the page once more.
 */
export function tellValues(page: PDFPageProxy, notes: Note[], annotationMode: number = AnnotationMode.ENABLE): number {
  const undrawn = notes.filter(isUndrawn);
  // In any other mode it is the tool that shows the fields.
  if (annotationMode !== AnnotationMode.ENABLE || undrawn.length === 0) return annotationMode;
  const told = page._transport.annotationStorage;
  for (const [id] of [...told]) told.remove(id);
  for (const { id, fieldValue } of undrawn) told.setValue(id, { value: fieldValue });
  return AnnotationMode.ENABLE_STORAGE;
}

const isUndrawn = ({ fieldType, fieldValue, hasAppearance }: Note) =>
  (fieldType === 'Tx' || fieldType === 'Ch') && !hasAppearance && String(fieldValue ?? '').trim() !== '';
