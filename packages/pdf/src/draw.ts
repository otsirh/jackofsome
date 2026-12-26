import { OPS, RenderingCancelledException, type PDFPageProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { lyingOn, tellValues } from './lying.ts';
import { mendPatterns, type Graphics } from './patterns.ts';
import { isReadWhole, placeOf } from './whole.ts';

type How = Parameters<PDFPageProxy['render']>[0] & {
  /** Where pdf.js is to get canvases from, if not from the place that everything it draws shares. */
  canvasFactory?: object;
};

export interface Drawing {
  /** Resolves when the page is drawn, as far as pdf.js can read it. Rejects if the page cannot be drawn. */
  drawn: Promise<void>;
  /** Whether that is all of the page: what pdf.js cannot read, it leaves out without a word. This may take a little longer. */
  whole: Promise<boolean>;
  cancel: () => void;
}

/** Draws a page. If a file of the site is missing for it, this goes on once the file is here. */
export function draw(page: PDFPageProxy, { canvasFactory, ...how }: How): Drawing {
  let whole = true;
  /** Only then is there something that draws. */
  let hasBegun = false;
  let task: RenderTask | null = null;
  let isCancelled = false;

  const begin = (annotationMode: number): RenderTask => {
    if (isCancelled) throw new RenderingCancelledException(`Page ${page.pageNumber} is not drawn any more`);
    const transport = page._transport;
    const shared = transport.canvasFactory;
    try {
      // pdf.js asks for it as soon as it is told to draw.
      if (canvasFactory) transport.canvasFactory = canvasFactory;
      return page.render({
        ...how,
        annotationMode,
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
    } finally {
      transport.canvasFactory = shared;
    }
  };
  // First pdf.js reads what lies on the page. If it cannot, it says so only here: it would stop drawing halfway, and call the
  // page drawn.
  const drawn = lyingOn(page).then(async (notes) => {
    task = begin(tellValues(page, notes, how.annotationMode));
    await task.promise;
  });
  const all = drawn.then(() => whole && isReadWhole(page, how.annotationMode));
  // Whoever waits for the page only has the reason from there.
  all.catch(() => {});
  return {
    drawn,
    whole: all,
    cancel() {
      isCancelled = true;
      task?.cancel();
    },
  };
}
