import { PDFArray, PDFDict, PDFName, type PDFObject } from '@cantoo/pdf-lib';
import { valuesOf } from './resources.ts';

const name = PDFName.of;

/** All that a note, a field or a page does, when it is pressed, filled in, opened or left, or on the way from step to step in a presentation. */
export const actionsOn = (owner: PDFDict): Generator<PDFDict> =>
  actionsFrom([owner.lookup(name('A')), ...valuesOf(owner.lookup(name('AA'))), ...stepsOn(owner).flatMap((step) => [step.lookup(name('NA')), step.lookup(name('PA'))])]);

/** What appears on a page one after the other. Each step leads to the next and to the one before. */
function stepsOn(page: PDFDict): PDFDict[] {
  const steps = new Set<PDFDict>();
  const open = [page.lookup(name('PresSteps'))];
  for (const step of open) {
    if (!(step instanceof PDFDict) || steps.has(step)) continue;
    steps.add(step);
    open.push(step.lookup(name('Next')), step.lookup(name('Prev')));
  }
  return [...steps];
}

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
