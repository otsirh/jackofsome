/**
 * Tells whether an element is on the screen or at most so many pixels above or below it: once at the start, and then whenever that
 * changes. Returns what ends it.
 */
export function watchNear(element: Element, pixels: number, tell: (isNear: boolean) => void): () => void {
  const observer = new IntersectionObserver((entries) => {
    // A browser that has much to do tells several things at once. By then only the last one is true.
    const { isIntersecting, boundingClientRect: { width } } = entries.at(-1)!;
    // To Chrome 109, whatever is put at another place in a list is gone for a moment. It is asked again, and if the element really
    // is in no place at all, that is so.
    if (!isIntersecting && width === 0 && element.getBoundingClientRect().width > 0) {
      observer.unobserve(element);
      observer.observe(element);
      return;
    }
    tell(isIntersecting);
  }, { rootMargin: `${pixels}px 0px` });
  observer.observe(element);
  return () => observer.disconnect();
}
