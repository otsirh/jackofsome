import { onWindow } from './onWindow.ts';
import { reachOf, sightOfWork, visibleWindow } from './visiblePart.ts';

type End = 'bottom' | 'top';

/** The messages that float over the page now, the oldest first, and at which end of what is seen each of them stands. */
const afloat = new Map<HTMLElement, End>();
/** Between a message and the toolbar, what has the focus, or another message. In pixels. */
const GAP = 8;
let stopWatching: () => void;

/**
 * For the `ref` of a message at the bottom of the window: keeps it in the size that it always has, and where it is seen.
 * Under the keyboard of a phone the window goes on, and there nobody sees a message that comes while they are typing. On
 * a page that has been made larger the bottom of the window is out of sight as well.
 *
 * It does not lie over what has the focus: there somebody types, or sees by it where the keyboard is. If it has no room at
 * the bottom of what is seen, it stands under the toolbar, and if it has none there either, it says less. On a phone that
 * lies on its side there may be no room for any of it, and then it waits under the keyboard.
 */
export function floatInSight(message: HTMLElement | null): (() => void) | undefined {
  if (!message) return;
  if (afloat.size === 0) stopWatching = watch();
  afloat.set(message, 'bottom');
  sizes().observe(message);
  placeAll();
  return () => {
    sizes().unobserve(message);
    afloat.delete(message);
    if (afloat.size === 0) stopWatching();
    // The one that is left may have stood above this one.
    placeAll();
  };
}

/** In the next frame. By then what somebody types has its new size, and the page has gone where the focus is. */
const placeSoon = () => void requestAnimationFrame(placeAll);
let observer: ResizeObserver | undefined;
const sizes = () => (observer ??= new ResizeObserver(placeSoon));

function watch(): () => void {
  const view = window.visualViewport!;
  // When the keyboard comes or goes, all of it is another picture. Otherwise a message stays at its end as long as it can.
  const onResize = () => {
    for (const message of afloat.keys()) afloat.set(message, 'bottom');
    placeAll();
  };
  view.addEventListener('resize', onResize);
  view.addEventListener('scroll', placeAll);
  const stops = [onWindow('focusin', placeSoon), onWindow('input', placeSoon)];
  return () => {
    view.removeEventListener('resize', onResize);
    view.removeEventListener('scroll', placeAll);
    for (const stop of stops) stop();
  };
}

function placeAll(): void {
  const { scale } = window.visualViewport!;
  const size = Math.min(1, 1 / scale);
  const sight = visibleWindow();
  const start = sightOfWork().top;
  const focus = reachOfFocus();
  const isInTheWay = focus !== null && focus.bottom > start && focus.top < sight.bottom;
  /** What is free at each end. A message takes its part of it. */
  const free = {
    bottom: { from: isInTheWay ? focus.bottom : start, to: sight.bottom },
    top: { from: start, to: isInTheWay ? focus.top : start },
  };

  for (const [message, before] of afloat) {
    message.style.removeProperty('--lines');
    // It becomes smaller towards the middle of its lower edge (tokens.css), so that is what stays where the styles say.
    message.style.transform = `scale(${size})`;
    // Another message says more, and this one is not shown beside it.
    if (message.offsetHeight === 0) continue;
    const margins = { bottom: Number.parseFloat(getComputedStyle(message).bottom) * size, top: GAP * size };
    const room = (end: End) => free[end].to - free[end].from - margins[end] - GAP * size;
    const isEnough = (end: End) => room(end) >= message.offsetHeight * size;
    let end: End | null = before;
    if (!isEnough(end)) {
      end = room('top') > room('bottom') ? 'top' : 'bottom';
      if (!isEnough(end) && !shorten(message, room(end) / size)) end = null;
    }

    const box = message.getBoundingClientRect();
    const x = size < 1 ? (sight.left + sight.right - box.left - box.right) / 2 : 0;
    let y: number;
    if (end === 'top') {
      y = free.top.from + margins.top - box.top;
      free.top.from = box.bottom + y;
    } else {
      // Without room it is where it would be without the keyboard, and that lies over it.
      const lower = end ? free.bottom.to : sight.top + Math.max(sight.bottom - sight.top, document.documentElement.clientHeight / scale);
      y = lower - margins.bottom - box.bottom;
      if (end) free.bottom.to = box.top + y;
    }
    afloat.set(message, end ?? 'bottom');
    // As long as the page has its usual size, there can only be less in sight than the window holds, and not more.
    message.style.transform = size < 1 || y < -1 ? `translate(${x}px, ${y}px) scale(${size})` : '';
  }
}

/** From where to where what has the focus reaches, if somebody types there or has come to it with the keyboard. */
function reachOfFocus(): { top: number; bottom: number } | null {
  const focus = document.querySelector(':focus-visible');
  if (!focus || [...afloat.keys()].some((message) => message.contains(focus))) return null;
  return reachOf(focus.closest('[data-draft]') ?? focus);
}

/** Leaves out the end of what a message says, so that it is no higher than this. False if there is no room for a single line. */
function shorten(message: HTMLElement, height: number): boolean {
  const text = message.querySelector('p')!;
  const lines = Math.floor((height - message.offsetHeight + text.offsetHeight) / Number.parseFloat(getComputedStyle(text).lineHeight));
  if (lines > 0) message.style.setProperty('--lines', String(lines));
  return lines > 0;
}
