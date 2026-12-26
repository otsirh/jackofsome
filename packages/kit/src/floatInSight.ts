import { visibleWindow } from './visiblePart.ts';

/** The messages that float over the page now. */
const afloat = new Set<HTMLElement>();
const placeAll = () => afloat.forEach(place);
let sizes: ResizeObserver | undefined;

/**
 * For the `ref` of a message at the bottom of the window: keeps it at the bottom of what is seen, and in the size it always
 * has. Under the keyboard of a phone the window goes on, and there nobody sees a message that comes while they are typing.
 * On a page that has been made larger the bottom of the window is out of sight as well.
 */
export function floatInSight(message: HTMLElement | null): (() => void) | undefined {
  if (!message) return;
  if (afloat.size === 0) for (const type of ['resize', 'scroll']) window.visualViewport!.addEventListener(type, placeAll);
  afloat.add(message);
  sizes ??= new ResizeObserver(placeAll);
  sizes.observe(message);
  placeAll();
  return () => {
    sizes!.unobserve(message);
    afloat.delete(message);
    if (afloat.size === 0) for (const type of ['resize', 'scroll']) window.visualViewport!.removeEventListener(type, placeAll);
    // The one that is left may have stood above this one.
    placeAll();
  };
}

function place(message: HTMLElement): void {
  const size = Math.min(1, 1 / window.visualViewport!.scale);
  // It becomes smaller towards the middle of its lower edge (tokens.css), so that is what stays where the styles say.
  message.style.transform = `scale(${size})`;
  const [box, sight] = [message.getBoundingClientRect(), visibleWindow()];
  const above = Number.parseFloat(getComputedStyle(message).bottom);
  const x = size < 1 ? (sight.left + sight.right - box.left - box.right) / 2 : 0;
  const y = sight.bottom - above * size - box.bottom;
  // As long as the page has its usual size, there can only be less in sight than the window holds, and not more.
  const moves = box.height > 0 && (size < 1 || y < -1);
  message.style.transform = moves ? `translate(${x}px, ${y}px) scale(${size})` : '';
}
