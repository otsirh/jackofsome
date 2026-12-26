import { useSamePlace, visiblePart, type Sight } from '@jackofsome/kit';
import { useLayoutEffect, useState, type RefObject } from 'react';

/** CSS pixels per PDF point at 100%. */
export const ACTUAL_SIZE = 96 / 72;

interface Viewer {
  viewer: RefObject<HTMLElement | null>;
  pages: RefObject<(HTMLElement | null)[]>;
  /** The widest page, in points. */
  widest: number;
  /** What the person has selected on a page, if there is anything. */
  selected: () => Element | null;
}

/** Pages fit the available width until the user zooms. Whatever changes their size, a person stays at the same place of the document. */
export function useZoom({ viewer, pages, widest, selected }: Viewer) {
  const [width, setWidth] = useState<number | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = viewer.current!;
    const measure = () => setWidth(element.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [viewer]);

  const fit = width === null ? ACTUAL_SIZE : clamp((width - 32) / widest, 0.2, ACTUAL_SIZE * 1.25);
  const scale = chosen ?? fit;
  useSamePlace({ viewer, sheets: () => pages.current, selected, size: `${width} ${scale}` });
  return {
    scale,
    zoomBy: (factor: number) => setChosen(clamp(scale * factor, 0.2, 6)),
    zoomFit: () => setChosen(null),
  };
}

/** The point of the document in the middle of the visible area: the page, and the place on it in points. */
export function visibleCenter(viewer: HTMLElement, pages: (HTMLElement | null)[], scale: number) {
  const sight = visiblePart(viewer);
  return pageAt((sight.left + sight.right) / 2, (sight.top + sight.bottom) / 2, pages, scale, sight);
}

/**
 * The page at a point of the window, and the place on it in points. The pages lie under one another, so it is
 * the height that decides: beside a page the point still belongs to it, and between two, to the nearer one.
 * Only what is in `sight` counts: a point outside it is taken for the nearest one inside, and a page that
 * cannot be seen is the answer only if no other one can.
 */
export function pageAt(x: number, y: number, pages: (HTMLElement | null)[], scale: number, sight: Sight) {
  const across = clamp(x, sight.left, sight.right);
  const down = clamp(y, sight.top, sight.bottom);
  let best = { page: 0, x: 0, y: 0, distance: Infinity, seen: false };
  pages.forEach((element, page) => {
    if (!element) return;
    const box = element.getBoundingClientRect();
    const seen = box.left < sight.right && box.right > sight.left && box.top < sight.bottom && box.bottom > sight.top;
    const distance = Math.max(box.top - down, down - box.bottom, 0);
    if (seen === best.seen ? distance < best.distance : seen) {
      best = { page, x: (across - box.left) / scale, y: (down - box.top) / scale, distance, seen };
    }
  });
  return best;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
