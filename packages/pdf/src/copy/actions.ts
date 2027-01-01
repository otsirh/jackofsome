import { PDFArray, PDFDict, PDFName, type PDFObject } from '@cantoo/pdf-lib';
import { valuesOf } from './resources.ts';

const name = PDFName.of;

/** All that a note, a field or a page does, when it is pressed, filled in, opened or left. One action may have others that follow it. */
export function* actionsOn(owner: PDFDict): Generator<PDFDict> {
  const met = new Set<PDFObject | undefined>();
  const open = [owner.lookup(name('A')), ...valuesOf(owner.lookup(name('AA')))];
  for (const action of open) {
    if (met.has(action)) continue;
    met.add(action);
    if (action instanceof PDFArray) for (let index = 0; index < action.size(); index++) open.push(action.lookup(index));
    if (!(action instanceof PDFDict)) continue;
    yield action;
    open.push(action.lookup(name('Next')));
  }
}
