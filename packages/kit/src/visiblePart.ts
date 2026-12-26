export type Sight = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;

/** What a person sees of an element. */
export function visiblePart(element: HTMLElement): Sight {
  const box = element.getBoundingClientRect();
  const sight = visibleWindow();
  return {
    left: Math.max(box.left, sight.left),
    top: Math.max(box.top, sight.top),
    right: Math.min(box.right, sight.right),
    bottom: Math.min(box.bottom, sight.bottom),
  };
}

/**
 * What a person sees of the window, measured like the places of elements. On a page made larger with two fingers that is
 * less than all of it.
 */
export function visibleWindow(): Sight {
  const { pageLeft, pageTop, offsetLeft, offsetTop, width, height } = window.visualViewport!;
  const page = document.documentElement.getBoundingClientRect();
  const isNear = (one: number, other: number) => Math.abs(one - other) < 1;
  // An iPhone measures the places of elements from the corner of what is seen, and the other browsers from that of the window.
  // When it is turned with its keyboard up, for 0.4 seconds its `pageTop` is still the one from before (seen in iOS 27.3).
  const isFromWindow = isNear(pageLeft + page.left, offsetLeft) && isNear(pageTop + page.top, offsetTop);
  const [left, top] = isFromWindow ? [offsetLeft, offsetTop] : [0, 0];
  return { left, top, right: left + width, bottom: top + height };
}

/**
 * What a person sees of the work itself: the window without the toolbar. In every tool that is the first thing of the work,
 * and stays at the top of the window when the page is scrolled.
 *
 * So where it stands is worked out and not asked for. After the page has scrolled by itself, an iPhone with its keyboard up
 * tells for a few frames where the toolbar would be if it had scrolled along (seen in iOS 27.3).
 */
export function sightOfWork(): Sight {
  const sight = visibleWindow();
  const toolbar = document.querySelector('.toolbar');
  if (!toolbar) return sight;
  const { offsetTop, pageTop, height } = window.visualViewport!;
  // How much of the window is out of sight above the point from which the places are measured. On an iPhone these two numbers
  // may still be the ones from before the page has scrolled, and what is seen goes as far down in the window as it can.
  const above = Math.max(0, Math.min(offsetTop + window.scrollY - pageTop, document.documentElement.clientHeight - height));
  const start = toolbar.parentElement!.getBoundingClientRect().top;
  // In a very small window it scrolls away with the work.
  const top = getComputedStyle(toolbar).position === 'sticky' ? Math.max(start, -above) : start;
  const end = top + toolbar.getBoundingClientRect().height;
  return { ...sight, top: Math.max(sight.top, Math.min(end, sight.bottom)) };
}

/** From where to where something on the page reaches, with the buttons that belong to it. They can stand beside it. */
export function reachOf(element: Element): Sight {
  const parts = [element, ...element.querySelectorAll('button')].map((part) => part.getBoundingClientRect());
  return {
    left: Math.min(...parts.map(({ left }) => left)),
    top: Math.min(...parts.map(({ top }) => top)),
    right: Math.max(...parts.map(({ right }) => right)),
    bottom: Math.max(...parts.map(({ bottom }) => bottom)),
  };
}

/**
 * How much of the page is to be seen below what somebody works on, in pixels. Safari has a strip of up to 18 over the lower
 * end of the window for its own bar: a press there only closes the keyboard, and the page never hears of it (measured in
 * iOS 27.3). On a phone that lies on its side there is hardly room for the line itself.
 */
export const roomBelow = ({ top, bottom }: Sight): number => Math.min(24, (bottom - top) / 4);

/**
 * Down to where a text may reach that somebody types at its end, in the frame around `input`. Where there is not even room
 * for its last line, that one is in the middle of what is seen: then it is not the letters that are cut off, but the space
 * above and below them.
 */
export function lowestEnd(input: HTMLTextAreaElement, sight: Sight): number {
  const [line, lowest] = [lineOf(input), sight.bottom - roomBelow(sight)];
  return line > lowest - sight.top ? (sight.top + sight.bottom + line) / 2 : lowest;
}

/** How high a line is that somebody types. The browser may have laid it out larger than it is seen (`exactLetters.ts`). */
export const lineOf = (input: HTMLTextAreaElement): number => (
  Number.parseFloat(getComputedStyle(input).lineHeight) * (input.getBoundingClientRect().height / input.offsetHeight)
);
