export type Sight = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;

/**
 * What a person sees of an element. After a pinch that is less than the window, and Safari then also gives
 * the window another size.
 */
export function visiblePart(element: HTMLElement): Sight {
  const box = element.getBoundingClientRect();
  const { offsetLeft, offsetTop, width, height } = window.visualViewport!;
  return {
    left: Math.max(box.left, offsetLeft),
    top: Math.max(box.top, offsetTop),
    right: Math.min(box.right, offsetLeft + width),
    bottom: Math.min(box.bottom, offsetTop + height),
  };
}
