import { useEffect, useLayoutEffect, type RefObject } from 'react';
import { glide, glideOn } from './bringIntoView.ts';
import { isTurning } from './samePlace.ts';
import { lowestEnd, reachOf, roomBelow, visibleWindow } from './visiblePart.ts';

/**
 * After the keyboard has come up, the browser may take the page along by itself, and something above the work may change. Once
 * nothing has moved the page for so long, in milliseconds, it is seen whether the text is still covered.
 */
const AT_REST = 100;

/**
 * Keeps a text that somebody types on a page or on a picture above the keyboard of a phone. Every browser does that for a
 * field that is pressed on. But the box for such a text opens under the finger and gets the focus from us, and with
 * `preventScroll`: a computer has no keyboard that comes up, and there the page is to stay where it is. Then Safari does
 * not move it on an iPhone either. With the first letter it does, but only until the line is above the keys. The bar that
 * floats over them still covers it (seen in iOS 27.3).
 *
 * `input` stands in a frame with its buttons, and those are to be seen as well.
 */
export function useAboveKeyboard(input: RefObject<HTMLTextAreaElement | null>, { id, text, size }: { id: string; text: string; size: number }): void {
  // Ends together with the box, and not a moment later: the keyboard goes away with it, and that is heard here.
  useLayoutEffect(() => {
    const view = window.visualViewport!;
    let { height, scale } = view;
    const stop = new AbortController();
    const { signal } = stop;
    let look: ReturnType<typeof setTimeout>;
    /**
     * Whether some of the text is in the window, be it under the keyboard. Without that, `before` was seen of it, in pixels.
     * Whoever has gone to see something else meanwhile stays there.
     */
    const isHere = (before: number) => {
      const { top } = visibleWindow();
      const frame = input.current!.parentElement!.getBoundingClientRect();
      return frame.bottom > top && frame.top < top + before;
    };
    const lookOnceAtRest = (before: number) => {
      const { pageTop } = view;
      clearTimeout(look);
      look = setTimeout(() => {
        if (view.pageTop !== pageTop) lookOnceAtRest(before);
        else if (isHere(before)) raise(input.current!);
      }, AT_REST);
    };
    view.addEventListener('resize', () => {
      const before = height;
      const isLower = view.height < before && view.scale === scale;
      ({ height, scale } = view);
      // So does who has made the page larger with two fingers.
      if (!isLower) return;
      // A keyboard may get a line of suggestions once the page is on its way already, which has further to go then.
      glideOn();
      if (isHere(before)) lookOnceAtRest(before);
    }, { signal });
    // It is the person who scrolls. When the browser takes a finger for that, it says so in this way.
    for (const type of ['wheel', 'pointercancel']) window.addEventListener(type, () => clearTimeout(look), { capture: true, passive: true, signal });
    signal.addEventListener('abort', () => clearTimeout(look));
    return () => stop.abort();
  }, [input]);

  // Every new line goes further down, and so do larger letters.
  useEffect(() => {
    if (isWindowCovered()) raise(input.current!);
  }, [input, id, text, size]);
}

/** Whether something lies over the lower end of the window. The page itself knows nothing of it. A scrollbar is no more than 20 pixels. */
function isWindowCovered(): boolean {
  const { height, scale } = window.visualViewport!;
  return height * scale < document.documentElement.clientHeight - 20;
}

function raise(input: HTMLTextAreaElement): void {
  // Safari scrolls whole pixels only, and would be asked for the rest of one with every letter.
  if (isTurning() || hiddenOf(input) < 1) return;
  // Not `scrollBy()`: for a page that glides already, Safari adds that to a place of which the page has not heard yet.
  glide((behavior) => window.scrollTo({ top: window.scrollY + hiddenOf(input), behavior }));
}

/** By how much a text has to come up. That is nothing for one that has been closed meanwhile. */
function hiddenOf(input: HTMLTextAreaElement): number {
  const frame = input.parentElement!;
  const sight = visibleWindow();
  let { top, bottom } = reachOf(frame);
  if (bottom - top > sight.bottom - sight.top - roomBelow(sight)) {
    // Not all of it has room. Then the end of the text is where the letters appear, and elsewhere the browser follows them.
    if (input.selectionEnd < input.value.length) return 0;
    ({ bottom } = frame.getBoundingClientRect());
  }
  return Math.max(0, bottom - lowestEnd(input, sight));
}
