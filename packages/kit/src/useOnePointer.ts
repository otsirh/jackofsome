import { useEffectEvent, useLayoutEffect, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { takeHold } from './takeHold.ts';

/** For so long after a pen was last near the glass, in milliseconds, a touch may still be the hand that holds it. */
const PEN_AT_HAND = 2000;
/** A finger that has gone this far, in pixels, is drawing. Before that, a second one beside it means that the two make the page larger. */
const DRAWING = 10;

interface Options {
  /** Two fingers make the page larger there. It is `touch-action` that lets them. */
  zooms?: boolean;
}

type Step = 'move' | 'end' | 'drop';
type Heard = Pick<PointerEvent, 'type' | 'pointerId' | 'pointerType' | 'isPrimary' | 'button' | 'buttons' | 'clientX' | 'clientY' | 'timeStamp'>;

/**
 * Whom a line belongs to when several pointers are on the glass, such as a pen and the hand that holds it: to the one
 * that began it. Nobody else adds to it or ends it.
 *
 * A pen and a mouse go before a touch, which may be the palm. When they come, what the touch has begun is dropped, and
 * as long as a pen is at hand no touch begins anything. That goes by the time and not by whether the pen has left:
 * the page is not always told, and a finger must never be shut out for good.
 *
 * Apart from the hook, so that it can be tested without a page.
 */
export function onePointer({ zooms = false }: Options = {}) {
  /** The pointer that draws, where it came down, and where it was last. `seen` is what was seen of the page when another finger joined it. */
  let holder: { id: number; type: string; x: number; y: number; last: { x: number; y: number }; draws: boolean; seen?: string } | null = null;
  let penAt = -Infinity;
  /** The press that is being heard of is the second finger of two that make the page larger. */
  let pinches = false;

  const letGo = (...steps: Step[]) => {
    holder = null;
    return steps;
  };

  return {
    /** What an event means for the line that is being drawn, step by step. It is asked about every event on the page, also beside the canvas. */
    hear(event: Heard): Step[] {
      const press = event.type === 'pointerdown';
      const pen = event.pointerType === 'pen';
      // Also one that is still in the air, that has its button pressed or that is turned around to erase. Those draw nothing.
      if (pen) penAt = event.timeStamp;
      if (press) pinches = false;
      if (!holder) return [];

      if (!press && event.pointerId === holder.id) {
        // Chromium does not always say so when it takes the fingers for making the page larger. But then the page moves.
        if (event.type === 'pointercancel' || (holder.seen && holder.seen !== seenOfPage())) return letGo('drop');
        const { clientX: x, clientY: y } = event;
        // On a busy phone, a quick stroke can be over before the page has heard of a single move.
        if (event.type === 'pointerup') return x === holder.last.x && y === holder.last.y ? letGo('end') : letGo('move', 'end');
        // With nothing pressed, it was let go where the page could not see it, over another window for one.
        if (event.buttons === 0) return letGo('end');
        holder.draws ||= Math.hypot(x - holder.x, y - holder.y) > DRAWING;
        holder.last = { x, y };
        return ['move'];
      }
      // If it is the first of its kind on the glass, the one before has left, and the page was not told.
      if (press && event.isPrimary && event.pointerType === holder.type) return letGo('drop');
      if (holder.type !== 'touch') return [];
      if (pen || (press && event.pointerType === 'mouse')) return letGo('drop');
      if (!press || !zooms) return [];
      if (holder.draws) {
        holder.seen ??= seenOfPage();
        return [];
      }
      pinches = true;
      return letGo('drop');
    },

    /** Whether a press on the canvas begins a line. `hear` has to know of it already. */
    takes({ pointerId: id, pointerType: type, button, clientX: x, clientY: y, timeStamp }: Heard): boolean {
      if (holder || pinches || button !== 0 || (type === 'touch' && timeStamp - penAt < PEN_AT_HAND)) return false;
      holder = { id, type, x, y, last: { x, y }, draws: false };
      return true;
    },
  };
}

/** Which part of the page is seen, and how large. */
function seenOfPage(): string {
  const { scale, pageLeft, pageTop } = window.visualViewport!;
  return [scale, pageLeft, pageTop].join();
}

interface Line {
  begin: (event: PointerEvent) => void;
  /** Also comes for the place where the pointer lets go, if the page has not heard of it there before. */
  move: (event: PointerEvent) => void;
  /** The pointer has let go. */
  end: () => void;
  /** It was the palm, or a finger that makes the page larger. Nothing may be left of what it has begun. */
  drop: () => void;
}

/** For what is drawn by hand, a single pointer at a time: see `onePointer`. Gives what the canvas has to do on `pointerdown`. */
export function useOnePointer({ begin, ...steps }: Line, options?: Options) {
  const [pointers] = useState(() => onePointer(options));
  const hear = useEffectEvent((event: PointerEvent) => {
    for (const step of pointers.hear(event)) {
      // It was let go somewhere else. Firefox would still send the next click here, wherever it is made.
      if (step === 'end' && event.type !== 'pointerup') (event.target as Element).releasePointerCapture(event.pointerId);
      steps[step](event);
    }
  });
  // `useEffect` may stop listening only a moment after the canvas has gone.
  useLayoutEffect(() => {
    const stop = new AbortController();
    // Before the canvas hears of a press, it is known here whether something has to be dropped for it.
    const options = { capture: true, signal: stop.signal };
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) window.addEventListener(type, hear, options);
    return () => stop.abort();
  }, []);

  return (event: ReactPointerEvent) => {
    if (!pointers.takes(event.nativeEvent)) return;
    takeHold();
    event.currentTarget.setPointerCapture(event.pointerId);
    begin(event.nativeEvent);
  };
}
