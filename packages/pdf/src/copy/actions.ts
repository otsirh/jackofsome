import { PDFArray, PDFDict, PDFName, type PDFObject } from '@cantoo/pdf-lib';
import { valuesOf } from './resources.ts';

const name = PDFName.of;

/** All that a note, a field or a page does, when it is pressed, filled in, opened or left. */
export const actionsOn = (owner: PDFDict): Generator<PDFDict> => actionsFrom([owner.lookup(name('A')), ...valuesOf(owner.lookup(name('AA')))]);

/** These actions, and all those that follow them. */
export function* actionsFrom(open: (PDFObject | undefined)[]): Generator<PDFDict> {
  const met = new Set<PDFObject | undefined>();
  for (const action of open) {
    if (met.has(action)) continue;
    met.add(action);
    if (action instanceof PDFArray) for (let index = 0; index < action.size(); index++) open.push(action.lookup(index));
    if (!(action instanceof PDFDict)) continue;
    yield action;
    open.push(action.lookup(name('Next')));
  }
}
