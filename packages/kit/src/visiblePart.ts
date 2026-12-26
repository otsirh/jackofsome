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
  const { pageLeft, pageTop, width, height } = window.visualViewport!;
  // From the page and not from the window, as `offsetLeft` and `offsetTop` are: an iPhone measures the places of elements from
  // the corner of what is seen, and the other browsers from that of the window.
  const page = document.documentElement.getBoundingClientRect();
  const [left, top] = [pageLeft + page.left, pageTop + page.top];
  return { left, top, right: left + width, bottom: top + height };
}

/** What a person sees of the work itself: the window without the toolbar, wherever that is by now. */
export function sightOfWork(): Sight {
  const sight = visibleWindow();
  const toolbar = document.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? sight.top;
  return { ...sight, top: Math.max(sight.top, Math.min(toolbar, sight.bottom)) };
}

/** From where to where something on the page reaches, with the buttons that belong to it. They can stand above or below it. */
export function reachOf(element: Element): Pick<Sight, 'top' | 'bottom'> {
  const parts = [element, ...element.querySelectorAll('button')].map((part) => part.getBoundingClientRect());
  return { top: Math.min(...parts.map(({ top }) => top)), bottom: Math.max(...parts.map(({ bottom }) => bottom)) };
}
