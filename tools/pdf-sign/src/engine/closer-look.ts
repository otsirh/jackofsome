import { PDFArray, PDFDict, PDFName, PDFStream } from '@cantoo/pdf-lib';
import { load, save } from '@jackofsome/pdf/write';
import { entry, text } from './entries.ts';
import { drawnStates, widgetDict } from './fields.ts';
import type { Widget } from './types.ts';

/*
 * pdf.js reads and draws the files, and pdf-lib is there to write them. But of a form there are two
 * things that pdf.js does not get right, and for those the file is looked at with pdf-lib as well.
 * That takes a library which opening a file can do without, so it is fetched only if a file needs it.
 */

/**
 * A copy of the file in which every name of a field is a text. If one is anything else, pdf.js can
 * give up on every page that has a field, and not even draw it. Such a name is as good as none, and
 * the copy is without it. Undefined if there is none in the file.
 */
export async function withoutOddNames(bytes: Uint8Array, password: string | null): Promise<Uint8Array | undefined> {
  const doc = await load(bytes, password);
  const name = PDFName.of('T');
  let isChanged = false;
  // Only what belongs to the form, because elsewhere the same letter stands for other things, such as the fields that an
  // action hides. The set grows on the way: from its list to the fields, and from each part to those above and below it.
  const parts = new Set([entry(entry(doc.catalog, 'AcroForm'), 'Fields')]);
  for (const part of parts) {
    if (part instanceof PDFArray) part.asArray().forEach((_, index) => parts.add(part.lookup(index)));
    if (!(part instanceof PDFDict)) continue;
    parts.add(entry(part, 'Parent')).add(entry(part, 'Kids'));
    if (!part.get(name, true) || text(part.lookup(name)) !== undefined) continue;
    part.delete(name);
    isChanged = true;
  }
  return isChanged ? save(doc) : undefined;
}

/** Tells whether a button is on, by which of its drawings the file shows. pdf.js goes by the value alone. */
export async function readStates(bytes: Uint8Array, password: string | null): Promise<(button: Widget) => boolean> {
  const doc = await load(bytes, password);
  return (button) => {
    const dict = widgetDict(doc, button);
    const state = entry(dict, 'AS');
    return dict !== undefined && state instanceof PDFName && state !== PDFName.of('Off') && drawnStates(dict)?.lookup(state) instanceof PDFStream;
  };
}
