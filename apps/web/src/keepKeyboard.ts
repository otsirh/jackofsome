import { broughtByKeyboard, ignoreHeldKey } from '@jackofsome/kit';

/** What the Tab key can stop at, unless it is hidden. */
const STOPS = ':is(a[href], button, input, select, textarea, [tabindex]):not(:disabled)';
const isSeen = (stop: HTMLElement) => stop.tabIndex >= 0 && stop.getClientRects().length > 0 && getComputedStyle(stop).visibility === 'visible';

/**
 * When what the keyboard is on goes away, a browser leaves it on nothing: a file has opened in the place of the button that
 * asked for it, or a message has gone with its buttons. No frame shows any more where one is, Enter does nothing, and a
 * screen reader falls silent. Here the keyboard goes on to what has come in that place, or else to what is next to it.
 * A tool that knows better where to go on has `useKeyboard` for that, and comes first.
 *
 * As there, the focus is left alone while a mouse or a finger is in use.
 */
export function keepKeyboard() {
  let on: Element | null = null;
  /** Where that is. The browser keeps it right while the page changes, also when all that was around it has gone. */
  const place = new Range();
  /** And on which page of the site. */
  let address = '';
  let waiting = false;

  const goOn = () => {
    waiting = false;
    if (!on || on.isConnected || document.activeElement !== document.body) return;
    const part = document.querySelector('dialog[open]') ?? document.querySelector('main');
    const stops = [...(part?.querySelectorAll<HTMLElement>(STOPS) ?? [])];
    const next =
      // Back on the home page it is the tool that one comes from. The browser has scrolled there as well.
      stops.find((stop) => stop.getAttribute('href') === address && isSeen(stop))
      ?? stops.find((stop) => place.comparePoint(stop, 0) > 0 && isSeen(stop))
      ?? stops.findLast(isSeen);
    // A tool that is still on its way will be a change too.
    if (!next) return;
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    ignoreHeldKey();
  };
  const changes = new MutationObserver(() => {
    if (waiting || !on || on.isConnected) return;
    waiting = true;
    // A tool may still put the keyboard on something itself, and React may tell it only after the page has been drawn.
    requestAnimationFrame(() => setTimeout(goOn));
  });
  const onFocusIn = ({ target }: FocusEvent) => {
    if (!on && !broughtByKeyboard(target as Element)) return;
    on = target as Element;
    place.setStartBefore(on);
    place.collapse(true);
    address = location.pathname;
  };
  const onPointerDown = () => (on = null);

  changes.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('focusin', onFocusIn);
  window.addEventListener('pointerdown', onPointerDown, true);
  return () => {
    changes.disconnect();
    window.removeEventListener('focusin', onFocusIn);
    window.removeEventListener('pointerdown', onPointerDown, true);
  };
}
