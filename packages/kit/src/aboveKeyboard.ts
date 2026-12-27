import { useEffect, useLayoutEffect, type RefObject } from 'react';
import { smoothly } from './bringIntoView.ts';
import { isTurning } from './samePlace.ts';
import { lowestEnd, reachOf, roomBelow, visibleWindow } from './visiblePart.ts';

/** So long after the keyboard has come up it is seen whether the browser takes the page along by itself, in milliseconds. */
const THEIR_TURN = 100;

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
    let look: ReturnType<typeof setTimeout>;
    const onResize = () => {
      const { top } = visibleWindow();
      const frame = input.current!.parentElement!.getBoundingClientRect();
      // Whoever has gone to see something else meanwhile stays there. So does who has made the page larger with two fingers.
      const wasSeen = frame.bottom > top && frame.top < top + height;
      const isLower = view.height < height && view.scale === scale;
      ({ height, scale } = view);
      if (!wasSeen || !isLower) return;
      const { pageTop } = view;
      clearTimeout(look);
      look = setTimeout(() => view.pageTop === pageTop && raise(input.current!), THEIR_TURN);
    };
    view.addEventListener('resize', onResize);
    return () => {
      clearTimeout(look);
      view.removeEventListener('resize', onResize);
    };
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
  if (isTurning()) return;
  const frame = input.parentElement!;
  const sight = visibleWindow();
  let { top, bottom } = reachOf(frame);
  if (bottom - top > sight.bottom - sight.top - roomBelow(sight)) {
    // Not all of it has room. Then the end of the text is where the letters appear, and elsewhere the browser follows them.
    if (input.selectionEnd < input.value.length) return;
    ({ bottom } = frame.getBoundingClientRect());
  }
  const hidden = bottom - lowestEnd(input, sight);
  // Safari scrolls whole pixels only, and would be asked for the rest of one with every letter.
  if (hidden >= 1) window.scrollBy({ top: hidden, behavior: smoothly() });
}
