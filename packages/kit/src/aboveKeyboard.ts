import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { glide, glideOn } from './bringIntoView.ts';
import { later } from './later.ts';
import { AFTER_FINGER, fingersOn, type Pressed } from './lifted.ts';
import { isTurning } from './samePlace.ts';
import { lowestEnd, reachOf, roomBelow, visibleWindow } from './visiblePart.ts';

/**
 * After the keyboard has come up, the browser may take the page along by itself, and something above the work may change. Once
 * nothing has moved the page for so long, in milliseconds, it is seen whether the text is still covered.
 */
const AT_REST = 100;
/** As often a text is brought up that stays where it is. A slow phone needs its time, and at the end of a page there is no room. */
const TRIES = 5;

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
  const look = useRef<(before: number) => void>(null);
  // Ends together with the box, and not a moment later: the keyboard goes away with it, and that is heard here.
  useLayoutEffect(() => {
    const view = window.visualViewport!;
    let { height, scale } = view;
    const stop = new AbortController();
    const { signal } = stop;
    const on = <Type extends keyof WindowEventMap>(type: Type, act: (event: WindowEventMap[Type]) => void) =>
      window.addEventListener(type, act, { capture: true, passive: true, signal });
    /** What has been pressed since and is still held. A palm that rests on the glass was there before the text. */
    const down = new Map<number, Pressed>();
    let stopWaiting = () => {};
    /** Has the page looked at once more, as long as that is still to be done. */
    let again: (() => void) | undefined;
    const callOff = () => {
      stopWaiting();
      again = undefined;
    };
    /**
     * Whether some of the text is in the window, be it under the keyboard. Without that, `before` was seen of it, in pixels.
     * Whoever has gone to see something else meanwhile stays there.
     */
    const isHere = (before: number) => {
      const { top } = visibleWindow();
      const frame = input.current!.parentElement!.getBoundingClientRect();
      return frame.bottom > top && frame.top < top + before;
    };
    const lookOnceAtRest = (before: number, tries = TRIES) => {
      const { pageTop } = view;
      callOff();
      again = () => lookOnceAtRest(before);
      // Under a finger nothing moves, and after it only once the click has come.
      if (down.size > 0) return;
      // A busy page has not been drawn by then. Asked for the same way again and again before that, Safari's engine on a Mac goes nowhere.
      stopWaiting = later(AT_REST, () => {
        if (view.pageTop !== pageTop) lookOnceAtRest(before);
        else if (isHere(before) && raise(input.current!) && tries > 1) lookOnceAtRest(before, tries - 1);
        else again = undefined;
      });
    };
    look.current = lookOnceAtRest;
    view.addEventListener('resize', () => {
      const before = height;
      // On its way an iPhone stands on thirds of a pixel, and then the height is a 64th of one lower for a moment (seen in iOS 27.3).
      const isLower = view.height < before - 1 && view.scale === scale;
      ({ height, scale } = view);
      // Whoever has made the page larger with two fingers stays there as well.
      if (!isLower) return;
      // A keyboard may get a line of suggestions once the page is on its way already, which has further to go then.
      glideOn();
      if (isHere(before)) lookOnceAtRest(before);
    }, { signal });
    const letGo = (pointer: number) => {
      down.delete(pointer);
      again?.();
    };
    on('pointerdown', ({ pointerId, pointerType, target }) => {
      down.set(pointerId, { pointerType, target });
      stopWaiting();
    });
    on('pointerup', ({ pointerId }) => letGo(pointerId));
    for (const type of AFTER_FINGER) on(type, ({ target }) => fingersOn(target, down).forEach(letGo));
    // It is the person who scrolls. When the browser takes a finger for that, it says so in this way.
    on('pointercancel', ({ pointerId }) => {
      down.delete(pointerId);
      callOff();
    });
    on('wheel', callOff);
    signal.addEventListener('abort', callOff);
    return () => stop.abort();
  }, [input]);

  // Every new line goes further down, and so do larger letters. If a text that is pasted ends beyond the window, the browser goes
  // there by itself. It knows nothing of the keyboard, and Firefox does so a moment later, which ends the way of the page.
  useEffect(() => {
    if (isWindowCovered() && raise(input.current!)) look.current!(Infinity);
  }, [input, id, text, size]);
}

/** Whether something lies over the lower end of the window. The page itself knows nothing of it. A scrollbar is no more than 20 pixels. */
function isWindowCovered(): boolean {
  const { height, scale } = window.visualViewport!;
  return height * scale < document.documentElement.clientHeight - 20;
}

/** Brings a text up if it is covered, and says whether it was. */
function raise(input: HTMLTextAreaElement): boolean {
  // Safari scrolls whole pixels only, and would be asked for the rest of one with every letter.
  if (isTurning() || hiddenOf(input) < 1) return false;
  // Not `scrollBy()`: for a page that glides already, Safari adds that to a place of which the page has not heard yet.
  glide((behavior) => window.scrollTo({ top: window.scrollY + hiddenOf(input), behavior }));
  return true;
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
