import { useLayoutEffect, useState, type RefObject } from 'react';

/** CSS pixels per PDF point at 100%. */
export const ACTUAL_SIZE = 96 / 72;

/** Pages fit the available width until the user zooms. `widest` is the widest page, in points. */
export function useZoom(viewer: RefObject<HTMLElement | null>, widest: number) {
  const [fit, setFit] = useState(ACTUAL_SIZE);
  const [chosen, setChosen] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = viewer.current!;
    const measure = () => setFit(clamp((element.clientWidth - 32) / widest, 0.2, ACTUAL_SIZE * 1.25));
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [viewer, widest]);

  const scale = chosen ?? fit;
  return {
    scale,
    zoomBy: (factor: number) => setChosen(clamp(scale * factor, 0.2, 6)),
    zoomFit: () => setChosen(null),
  };
}

/** The point of the document in the middle of the visible area: the page, and the place on it in points. */
export function visibleCenter(viewer: HTMLElement, pages: (HTMLElement | null)[], scale: number) {
  const view = viewer.getBoundingClientRect();
  const top = Math.max(view.top, 0);
  const bottom = Math.min(view.bottom, window.innerHeight);
  const x = view.left + view.width / 2;
  const y = (top + bottom) / 2;
  let best = { page: 0, x: 0, y: 0, distance: Infinity };
  pages.forEach((element, page) => {
    if (!element) return;
    const box = element.getBoundingClientRect();
    const distance = Math.max(box.top - y, y - box.bottom, 0);
    if (distance < best.distance) best = { page, x: (x - box.left) / scale, y: (y - box.top) / scale, distance };
  });
  return best;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
