import { OPS, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { mendPatterns, type Graphics } from './patterns.ts';
import { isReadWhole, placeOf } from './whole.ts';

export interface Drawing {
  /** Resolves when the page is drawn, as far as pdf.js can read it. Rejects if the page cannot be drawn. */
  drawn: Promise<void>;
  /** Whether that is all of the page: what pdf.js cannot read, it leaves out without a word. This may take a little longer. */
  whole: Promise<boolean>;
  cancel: () => void;
}

/** Draws a page. If a file of the site is missing for it, this goes on once the file is here. */
export function draw(page: PDFPageProxy, how: Parameters<PDFPageProxy['render']>[0]): Drawing {
  let whole = true;
  /** Only then is there something that draws. */
  let hasBegun = false;
  const task = page.render({
    ...how,
    // Asked before each step. A step of its own waits for a picture, wherever that is drawn, in a pattern or a letter too.
    // pdf.js comes back to it when the picture is here, or null in its place.
    operationsFilter: (index, operations) => {
      if (!hasBegun) mendPatterns((task as unknown as { _internalRenderTask: { gfx: Graphics } })._internalRenderTask.gfx, () => (whole = false));
      hasBegun = true;
      const { fnArray, argsArray } = operations;
      if (fnArray[index] === OPS.dependency) {
        for (const id of argsArray[index] as string[]) {
          const place = placeOf(page, id);
          if (place.has(id) && place.get(id) === null) whole = false;
        }
      }
      return how.operationsFilter?.(index, operations) ?? true;
    },
  });
  // Where pdf.js cannot read what lies on the page, such as its fields, it stops halfway and calls the page drawn. It says
  // so only when it is asked for those. Not before the page is drawn: it reads the look of a field for both, from one and the
  // same place in the file, and at the same time each would miss what the other one has read. The field would come out empty.
  const drawn = task.promise.then(async () => void (await page.getAnnotations()));
  const all = drawn.then(() => whole && isReadWhole(page, how.annotationMode));
  // Whoever waits for the page only has the reason from there.
  all.catch(() => {});
  return { drawn, whole: all, cancel: () => task.cancel() };
}
