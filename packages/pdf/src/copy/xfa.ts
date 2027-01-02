import { PDFArray, PDFDict, PDFHexString, PDFName, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { unpacked } from '../content.ts';
import { filledIn, valuesAmong, type Part } from '../xfa.ts';
import { notesOf } from './drawn.ts';
import { inherited } from './duplicate.ts';
import { textIn } from './names.ts';
import { withParents } from './resources.ts';

const name = PDFName.of;
const TITLE = name('T');
const STATE = name('AS');
const LOOKS = name('AP');

/**
 * Writes into the fields of a form what is filled in for them only as XFA, as pdf.js showed it on the pages. That part of a form
 * goes by itself: it does not come along into a new file, and pdf-lib throws it away before it fills in a field. What an office
 * had filled in for somebody was gone then, without a word. Gives back the fields that hold something now. They have no drawing
 * of it yet.
 */
export function keepFilledIn(doc: PDFDocument): Set<PDFDict> {
  const kept = new Set<PDFDict>();
  const values = valuesIn(doc.catalog.lookup(name('AcroForm')));
  if (!values) return kept;
  for (const place of doc.getPages().flatMap(({ node }) => notesOf(node))) {
    const above = withParents(place);
    const field = above.find((one) => one.has(TITLE));
    if (!field || place.lookup(name('Subtype')) !== name('Widget') || (!kept.has(field) && inherited(place, 'V'))) continue;
    const value = filledIn(values, above.flatMap((one) => textIn(one.lookup(TITLE)) ?? []).reverse().join('.'));
    const written = value === undefined ? undefined : writtenIn(place, value);
    const isNothing = !/\S/.test(String(value));
    // Without a value, the field would show from now on what it has to begin with.
    if (!written || (isNothing && !inherited(place, 'DV'))) continue;
    field.set(name('V'), written);
    // What was chosen before, by its place in the list. That would count more than the value.
    for (const one of above) one.delete(name('I'));
    if (written instanceof PDFName) place.set(STATE, written);
    // How it was drawn when it was empty.
    else if (!isNothing) place.delete(LOOKS);
    kept.add(field);
  }
  return kept;
}

/** How a value is written in a field of this kind. It is `undefined` if pdf.js does not show it in there. */
function writtenIn(place: PDFDict, value: string | string[]): PDFObject | undefined {
  const isText = typeof value === 'string';
  switch (inherited(place, 'FT')) {
    case name('Tx'): return isText ? PDFHexString.fromText(value) : undefined;
    case name('Ch'): return isText ? PDFHexString.fromText(value) : place.context.obj(value.map((one) => PDFHexString.fromText(one)));
    case name('Btn'): {
      // Of buttons that belong together each has another value, and this is the one that is chosen.
      const looks = place.lookup(LOOKS);
      const drawn = looks instanceof PDFDict ? looks.lookup(name('N')) : undefined;
      return isText && /\S/.test(value) && drawn instanceof PDFDict && drawn.has(name(value)) ? name(value) : undefined;
    }
    default: return undefined;
  }
}

/** All that is filled in as XFA. */
function valuesIn(form: PDFObject | undefined): Part | undefined {
  const xfa = form instanceof PDFDict ? form.lookup(name('XFA')) : undefined;
  const list = xfa instanceof PDFArray ? xfa.asArray().map((_, index) => xfa.lookup(index)) : xfa && [undefined, xfa];
  return list && valuesAmong(list.flatMap((piece, index): [string, Uint8Array][] => {
    try {
      return index % 2 === 1 && piece ? [[textIn(list[index - 1]) ?? '', unpacked(piece, { upToDamage: true })]] : [];
    } catch {
      return [];
    }
  }));
}
