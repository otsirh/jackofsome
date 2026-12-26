import { PDFName, PDFStream, type PDFDocument } from '@cantoo/pdf-lib';
import { load } from '@jackofsome/pdf/write';
import { entry, inherited } from './entries.ts';
import { drawnStates, widgetDict } from './fields.ts';
import type { Widget } from './types.ts';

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

/** Tells whether somebody has signed in this field with a certificate. One that is no object of its own cannot be looked up, and counts as signed. */
export function isSignedIn(doc: PDFDocument, field: Widget): boolean {
  const dict = widgetDict(doc, field);
  return dict === undefined || entry(inherited(dict, 'V'), 'Contents') !== undefined;
}
