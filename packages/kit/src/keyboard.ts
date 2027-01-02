import { useEffect, useLayoutEffect, useReducer, useRef, useState, type MouseEvent } from 'react';
import { isPressByHand, onHand } from './atWork.ts';
import { belongsToField, ignoreHeldKey } from './keys.ts';

/**
 * For a tool where things come and go, and which has to work without a mouse as well. It knows whether the person is using
 * the keyboard, and sees to it that the keyboard is always on something: when what it was on has gone, `next` says where
 * it goes from there. While a mouse or a finger is in use, nothing of this happens, and the focus is left alone.
 *
 * In an editor a click puts things on a page or a picture. Without a mouse the button of the tool in use does that when it
 * is pressed once more, in the middle of what is seen: see `asksToPut`. There `work` is what can be undone. When it
 * changes, what the keyboard is on may have moved, and stays in sight.
 */
export function useKeyboard(next: (last: HTMLElement) => HTMLElement | null, work?: unknown) {
  /** What the keyboard is on. Null while a mouse or a finger is in use. */
  const [on, setOn] = useState<HTMLElement | null>(null);
  const [asked, takeFocus] = useReducer((times: number) => times + 1, 0);
  const answered = useRef(asked);
  const lastKey = useRef('');

  useEffect(() => {
    /** Whether the last thing that the person did was to press Tab. Of a text box nothing else says that the keyboard has led there. */
    let isTab = false;
    const onKeyDown = (event: KeyboardEvent) => {
      isTab = event.key === 'Tab';
      if (!belongsToField(event)) lastKey.current = event.key;
    };
    const onFocusIn = (event: FocusEvent) => {
      const element = event.target as HTMLElement;
      const byKeyboard = isTab || broughtByKeyboard(element);
      setOn((before) => (before || byKeyboard ? element : null));
    };
    const stop = onHand(() => {
      isTab = false;
      setOn(null);
    });
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('focusin', onFocusIn);
    return () => {
      stop();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('focusin', onFocusIn);
    };
  }, []);

  // At once. The shell goes on by itself soon after something has gone, and on a slow computer it would come first (`keepKeyboard()`).
  useLayoutEffect(() => {
    const wanted = asked !== answered.current;
    answered.current = asked;
    // Deleted, undone or done with. The browser then leaves the keyboard on nothing at all.
    const lost = on?.isConnected === false && document.activeElement === document.body;
    const goesTo = on && (wanted || lost) && next(on);
    if (!goesTo) return;
    goesTo.focus({ preventScroll: true });
    ignoreHeldKey();
  });

  useEffect(() => {
    if (on) keepInSight(on);
  }, [on, work]);

  /**
   * For a click on the button of a tool: whether it asks for the thing itself, because the tool is `chosen` already.
   * Only from the keyboard. Whoever has chosen the tool with a mouse finds out from the hint first what Enter will do,
   * and the space bar goes on doing nothing: it was meant to scroll the page.
   */
  const asksToPut = (event: MouseEvent<HTMLElement>, chosen: boolean): boolean => {
    if (isPressByHand(event)) return false;
    if (chosen && on) return true;
    if (lastKey.current !== ' ') setOn(event.currentTarget);
    ignoreHeldKey();
    return false;
  };

  return {
    on,
    /** After the next render the keyboard goes on to what is `next`, if it is in use. */
    takeFocus,
    asksToPut,
  };
}

/**
 * Scrolls by no more than it takes. A toolbar that stays on the screen can lie over something: the `scroll-margin` in the CSS
 * is for that. Chrome 109 cuts it off where the box with the pages begins, which scrolls from side to side, and leaves what
 * is near the start of the first page under the toolbar.
 */
function keepInSight(element: HTMLElement): void {
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const { top, height } = element.getBoundingClientRect();
  const margin = parseFloat(getComputedStyle(element).scrollMarginTop);
  if (top < margin && margin + height < innerHeight) window.scrollTo({ top: window.scrollY + top - margin, behavior: 'instant' });
}

/**
 * Whether the focus is on something because of the keyboard, and not after a click. The browser tells the two apart to show
 * where the focus is. Only for a text box it shows that after a click too, so of a text box this is not known.
 */
export const broughtByKeyboard = (element: Element): boolean => element.matches(':focus-visible') && !element.matches('input, textarea, select');

/**
 * For `useKeyboard` in a tool with a list from which things can be deleted. It goes on to the same button of the one that
 * has taken the place, or of the last one. If that is switched off there, it goes to the first one. Without anything in
 * the list, it goes to the first button of the tool, which is for adding some. Each thing says in `data-number` where it
 * stands, counted from 1, and still does so once it has gone.
 */
export function inItsPlace(gone: HTMLElement): HTMLElement | null {
  const item = gone.closest<HTMLElement>('[data-number]');
  if (!item) return null;
  const items = document.querySelectorAll('[data-number]');
  if (items.length === 0) return document.querySelector<HTMLElement>('main button');
  const buttons = [...items[Math.min(Number(item.dataset.number), items.length) - 1]!.querySelectorAll('button')];
  // Counted from the end: before those that all of them have, one may have another that asks for a password.
  const own = [...item.querySelectorAll('button')];
  const same = buttons.at(own.indexOf(gone as HTMLButtonElement) - own.length);
  return same && !same.disabled ? same : buttons[0]!;
}
