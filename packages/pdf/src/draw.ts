import { breathe } from '@jackofsome/kit';
import type { PDFPageProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { mendLetters } from './letters.ts';
import { hasLook, lyingOn, tellValues } from './lying.ts';
import { mendPatterns, type Graphics, type Steps } from './patterns.ts';
import { OPS } from './pdfjs.ts';
import { isReadWhole, placeOf } from './whole.ts';

export type { Graphics };

type How = Parameters<PDFPageProxy['render']>[0] & {
  /** Where pdf.js is to get canvases from, if not from the place that everything it draws shares. */
  canvasFactory?: object;
  /** Is given what draws the page, right before the first step, and may have it take some of the steps in another way. */
  onBegin?: (graphics: Graphics) => void;
};

export interface Drawing {
  /** Resolves when the page is drawn, as far as pdf.js can read it. Rejects if the page cannot be drawn. */
  drawn: Promise<void>;
  /** Whether that is all of the page: what pdf.js cannot read, it leaves out without a word. This may take a little longer. */
  whole: Promise<boolean>;
  cancel: () => void;
}

/** What pdf.js keeps to itself about a page that it draws. */
const insideOf = (task: RenderTask) =>
  (task as unknown as { _internalRenderTask: { gfx: Graphics; _useRequestAnimationFrame: boolean } })._internalRenderTask;

/**
 * Until pdf.js may take the next step. In front that is the next frame of the screen, as pdf.js has it by itself, so that
 * whatever moves on the page keeps moving. A tab that nobody looks at gets no frames, and there a breath will do.
 */
async function nextTurn(): Promise<void> {
  if (document.hidden) return breathe();
  await new Promise<void>((resolve) => {
    const goOn = () => {
      document.removeEventListener('visibilitychange', goOn);
      resolve();
    };
    requestAnimationFrame(goOn);
    // Once the tab is hidden, the frame that was asked for does not come any more.
    document.addEventListener('visibilitychange', goOn);
  });
}

/**
 * Has pdf.js draw a page, also in a tab that nobody looks at. By itself it can do without the frames of the screen too, but
 * offers that only for printing, where it would draw other notes and stamps than the ones on the screen.
 */
function render(page: PDFPageProxy, how: Parameters<PDFPageProxy['render']>[0]): RenderTask {
  const task = page.render(how);
  const inside = insideOf(task);
  if (inside._useRequestAnimationFrame) {
    inside._useRequestAnimationFrame = false;
    task.onContinue = (next: () => void) => void nextTurn().then(next);
  }
  return task;
}

/**
 * Prepares a canvas for a page that is not only looked at as it is drawn, but goes into a file or gets turned. By itself pdf.js
 * would take a context that is not see-through, on which Linux and Windows draw letters with coloured edges, made for the dots
 * of a screen. It takes the one that is there.
 */
export function seeThrough(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  return canvas.getContext('2d', { willReadFrequently: true });
}

/** Draws a page. If a file of the site is missing for it, this goes on once the file is here. */
export function draw(page: PDFPageProxy, { canvasFactory, onBegin, ...how }: How): Drawing {
  let whole = true;
  /** Only then is there something that draws. */
  let hasBegun = false;
  let task: RenderTask | null = null;
  let isCancelled = false;

  const begin = (annotationMode: number): RenderTask => {
    if (isCancelled) throw new Error(`Page ${page.pageNumber} is not drawn any more`);
    const transport = page._transport;
    const shared = transport.canvasFactory;
    try {
      // pdf.js asks for it as soon as it is told to draw.
      if (canvasFactory) transport.canvasFactory = canvasFactory;
      return render(page, {
        ...how,
        annotationMode,
        // Asked before each step. A step of its own waits for a picture, wherever that is drawn, in a pattern or a letter too.
        // pdf.js comes back to it when the picture is here, or null in its place.
        operationsFilter: (index, operations) => {
          if (!hasBegun) {
            hasBegun = true;
            const graphics = mendPatterns(mendLetters(insideOf(task!).gfx), () => (whole = false));
            onBegin?.(graphics);
          }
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
    const annotationMode = tellValues(page, notes, how.annotationMode);
    task = begin(annotationMode);
    if (notes.some(hasLook)) readToTheEnd(page, { ...how, annotationMode });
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

/** All the steps that a page is drawn in, also those of what lies on it. If it has just been drawn, they are there already. */
export async function stepsOf(page: PDFPageProxy): Promise<Steps> {
  let steps: Steps = { fnArray: [], argsArray: [] };
  const { canvas } = page._transport.canvasFactory.create(1, 1);
  // None of them is taken. By the end, the list that each of them is asked about has all of them.
  const operationsFilter = (_: number, all: Steps) => {
    steps = all;
    return false;
  };
  await draw(page, { canvas, viewport: page.getViewport({ scale: 1 }), operationsFilter }).drawn;
  return steps;
}

/**
 * Draws a page without what some of its fields show, each named by its id: without the letters, or without all of it. This is for
 * a tool that shows that itself. To be given to `draw()` as the `operationsFilter`.
 */
export function leavingOut(fields: ReadonlyMap<string, 'letters' | 'all'>): (index: number, steps: Steps) => boolean {
  let what: 'letters' | 'all' | undefined;
  return (index, { fnArray, argsArray }) => {
    const step = fnArray[index];
    if (step === OPS.beginAnnotation) what = fields.get((argsArray[index] as [id: string])[0]);
    else if (step === OPS.endAnnotation) what = undefined;
    else if (what) return what === 'letters' && step !== OPS.showText;
    return true;
  };
}

/**
 * Has pdf.js read a page to its end, whatever becomes of the drawing that it is read for. When that is called off, because
 * somebody zooms or scrolls on, pdf.js soon gives up what the page itself draws. But it goes on with the looks of all that lies
 * on it, and for whoever comes back to the page it would read on from there: only half of a stamp would be drawn, or none of
 * it. So this waits for all of the page too, and draws nothing.
 */
function readToTheEnd(page: PDFPageProxy, how: How): void {
  const { canvas } = page._transport.canvasFactory.create(1, 1);
  render(page, { ...how, canvas, operationsFilter: () => false }).promise.catch(() => {});
}
