import { isPressByHand } from './atWork.ts';

/**
 * For how many milliseconds a press can be the second one of a double click. Windows and macOS wait as long for it, unless
 * the person has set something else there.
 */
export const DOUBLE_CLICK = 500;
/**
 * How far from the first one it can be, in pixels. A finger, or a hand that shakes, does not meet the same spot twice. Yet
 * the next button can be meant, and the small ones that stand side by side are 40 pixels apart.
 */
export const NEAR = 30;

interface Press {
  on: Element;
  /** Pressed once more, the same button would only take back what it has done, or do it once more. */
  once: boolean;
  /** Where the mouse or the finger was. Null for a key, which presses what has the focus. */
  point: { x: number; y: number } | null;
  /** When the page showed what has come of it. Nobody can mean by a press what they have not seen yet. */
  shown: number;
  /** A second one has come already, and did not count. */
  followed: boolean;
  /** Where the page has taken the focus since. */
  ledTo: Element | null;
  /** In a text box there, the key was held down until it repeated itself. By then one has seen where it led, and means the next press. */
  held: boolean;
}

/** The last press that counted. Null if it was on nothing that is there to be pressed. */
let last: Press | null = null;

/**
 * Many people press everything twice, as they do with the icons on their desktop, and so does a hand that shakes. The
 * second press comes before they have seen what the first one did. By then something else can be in that place: the bin of
 * the next page, or a button in the dialog that has just opened. So the page does not hear of the second press.
 *
 * On a button that is still there every press counts, because zooming and turning take several. One where the second press
 * would only take back what the first one did, or do it once more, says `data-once`. One that opens the file picker of the
 * browser need not say so: asked twice, a browser may show it again once it is closed.
 *
 * Half a second after a press that counted, the next one does. So whoever deletes one page after another in the same place
 * gets on, by no more than two in a second.
 */
export function ignoreSecondPress(): void {
  // Both are heard here before any tool hears of them.
  window.addEventListener('click', onClick, true);
  window.addEventListener('keydown', onKeyDown, true);
}

/** For what acts as soon as it is pressed: whether that is a second press in the place of a button that has just gone. */
export const isSecondPress = (press: PointerEvent): boolean => last !== null && isSecond(press, null, last);

/** For when a press has made the page take the focus somewhere else. Pressed again, a key would do there what nobody has seen yet. */
export function focusLedOn(): void {
  if (!last) return;
  last.ledTo = document.activeElement;
  last.shown = performance.now();
}

/** For a click that has pressed nothing, such as the one that browsers send after something was dragged. The next one is no second press. */
export function nothingPressed(): void {
  last = null;
}

function onClick(event: MouseEvent): void {
  const opensPicker = (event.target as HTMLInputElement).type === 'file';
  // What the page presses by itself is a part of the press before, such as the field for files behind a button.
  if (!event.isTrusted) {
    if (last && opensPicker) last.once = true;
    return;
  }
  // Whoever presses a label presses its field too, right after it.
  const on = (event.target as Element).closest<HTMLElement>('a, button, label, [data-once]');
  if (last && isSecond(event, on, last)) {
    last.followed = true;
    event.preventDefault();
    event.stopPropagation();
    // The mouse has given it the focus, and now the space bar would press it instead of scrolling the page.
    if (isPressByHand(event) && on !== last.on) on?.blur();
    return;
  }
  last = null;
  if (!on) return;
  const { clientX: x, clientY: y } = event;
  // A key and a screen reader make a click too, but one that nobody counts.
  const press: Press = {
    on, once: opensPicker || on.matches('[data-once]'), point: isPressByHand(event) ? { x, y } : null,
    shown: Infinity, followed: false, ledTo: null, held: false,
  };
  last = press;
  // The page gets to this only when it is through with what was asked for. In a document of thousands of pages that takes a
  // while, and whoever sees nothing happen presses again.
  setTimeout(() => (press.shown = performance.now()));
}

function isSecond(event: MouseEvent, on: Element | null, first: Press): boolean {
  const { detail, timeStamp, clientX, clientY } = event;
  // The clicks of a mouse are counted by the browser, at the speed that the person has set in the system. Those of a finger
  // only some browsers count, and if a mouse moves a little in between, the count starts anew.
  if (timeStamp - first.shown >= DOUBLE_CLICK && (detail < 2 || first.followed)) return false;
  if (on === first.on) return first.once;
  // Nobody makes a double click with a key and then the mouse, nor the other way round (see `onKeyDown`).
  if (!first.point) return !isPressByHand(event) && on !== null && on === first.ledTo;
  // As long as the button is still there, so is what was beside it, and that can be meant however fast the press comes.
  const { x, y } = first.point;
  return Math.hypot(clientX - x, clientY - y) <= NEAR && !first.on.contains(document.elementFromPoint(x, y));
}

function onKeyDown(event: KeyboardEvent): void {
  const { key, repeat, timeStamp, target } = event;
  if (!last) return;
  // Held down, Enter clicks on and on, and nothing about those clicks says so.
  if (repeat && key === 'Enter') last.shown = timeStamp;
  // Whoever has gone on with another key, or from the mouse to the keys, knows where to.
  if (!repeat && (last.point || (key !== 'Enter' && key !== ' '))) last = null;
  // In a text box no click comes of it, but a line break or a space, also in the place of what is marked there.
  else if (!last.point && target === last.ledTo && last.ledTo?.matches('textarea, input')) {
    if (repeat || (!last.held && timeStamp - last.shown < DOUBLE_CLICK)) {
      event.preventDefault();
      event.stopPropagation();
      last.held = repeat;
    } else last = null;
  }
}
