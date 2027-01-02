import { PDFName, PDFStream, type PDFDict, type PDFDocument } from '@cantoo/pdf-lib';
import { load } from '@jackofsome/pdf/write';
import { entry, inherited, text } from './entries.ts';
import { drawnStates, mendPlaces, namedObject, widgetDict } from './fields.ts';
import type { ButtonWidget, Widget, WrittenField } from './types.ts';

/**
 * Tells whether a button is on, by which of its drawings the file shows. pdf.js goes by the value alone, so this looks into
 * the file with pdf-lib. That is a library which opening a file can do without, and it is fetched only if a file needs it.
 */
export async function readStates(bytes: Uint8Array, password: string | null): Promise<(button: Widget) => boolean> {
  const doc = await load(bytes, password);
  return (button) => {
    const dict = widgetDict(doc, button);
    const state = entry(dict, 'AS');
    return dict !== undefined && state instanceof PDFName && state !== PDFName.of('Off') && drawnStates(dict)?.lookup(state) instanceof PDFStream;
  };
}

/**
 * Tells the fields apart that have a name in common, like those of two filled copies of a form: for each of their places the
 * first place of the same field. pdf.js says nothing but the names, and two objects with the same one are two fields.
 */
export function tellApart(doc: PDFDocument, places: (Widget | WrittenField)[]): Map<string, string> {
  const isRound = (place: Widget | WrittenField): place is ButtonWidget => 'kind' in place && place.kind === 'radio';
  const pageOf = ({ page, field }: ButtonWidget) => `${page} ${field}`;
  const groups = new Map<string, PDFDict>();
  mendPlaces(doc);
  const objects = places.map((place) => {
    const dict = widgetDict(doc, place);
    const object = dict && namedObject(dict);
    if (!object || !isRound(place)) return object;
    // One round button is no choice. If it is a field by itself, it belongs to others.
    if (object === dict && !entry(dict, 'Kids')) return undefined;
    groups.set(pageOf(place), object);
    return object;
  });

  const pagesWith = new Map<string, Set<number>>();
  /** For each name its fields, and the first place of each. */
  const fields = new Map<string, Map<PDFDict | string | number, string>>();
  const firsts = places.map((place, index) => {
    let field: PDFDict | string | number = objects[index] ?? place.id;
    if (!objects[index] && isRound(place)) {
      // To the group on its page. If there is none, to all others like it, until another page has the same ones again.
      const alike = `${place.onValue} ${place.field}`;
      const pages = pagesWith.get(alike) ?? new Set();
      pagesWith.set(alike, pages.add(place.page));
      field = groups.get(pageOf(place)) ?? pages.size;
    }
    const known = fields.get(place.field) ?? new Map();
    fields.set(place.field, known);
    if (!known.has(field)) known.set(field, place.id);
    return known.get(field)!;
  });
  const shared = new Set([...fields].filter(([, known]) => new Set(known.values()).size > 1).map(([name]) => name));
  return new Map(places.flatMap(({ id, field }, index) => (shared.has(field) ? [[id, firsts[index]!]] : [])));
}

/**
 * What is to be filled in here, in the words of the form. By the standard the field says that, and not each of its places. But
 * pdf.js looks for it only there, and goes by the name of the field, which is for programs, if a field has several of them.
 */
export function hintOf(doc: PDFDocument, field: Widget): string | undefined {
  const dict = widgetDict(doc, field);
  // What is above the field is a group of fields, and says nothing of this one.
  return dict && [dict, namedObject(dict)].map((one) => text(entry(one, 'TU'))?.trim()).find(Boolean);
}

/** Tells whether somebody has signed in this field with a certificate. One that is no object of its own cannot be looked up, and counts as signed. */
export function isSignedIn(doc: PDFDocument, field: Widget): boolean {
  const dict = widgetDict(doc, field);
  return dict === undefined || entry(inherited(dict, 'V'), 'Contents') !== undefined;
}
