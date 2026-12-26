import { boundsOf, type Stroke } from './image.ts';

/** Around what had to get smaller, in pixels of the pad: enough to see where it ends, and to go on there. */
const ROOM = 12;
/** How far down on the pad the line to sign on is. */
const LINE = 0.75;

/** Where strokes are shown on the pad: made smaller by `scale`, and then moved. */
export interface View {
  scale: number;
  x: number;
  y: number;
}

/**
 * How to show strokes on a pad of this size, which may not be the one that they were drawn on: a phone is turned, a
 * window gets narrower. They stay where they are if they are all on it. If not, they are moved, and get as much smaller
 * as they have to.
 */
export function fit(strokes: Stroke[], width: number, height: number): View {
  const { left, top, right, bottom } = boundsOf(strokes);
  if (left >= 0 && top >= 0 && right <= width && bottom <= height) return { scale: 1, x: 0, y: 0 };
  const scale = Math.min(1, (width - 2 * ROOM) / (right - left), (height - 2 * ROOM) / (bottom - top));
  /** As near as can be to where `still` stays in its place. */
  const place = (from: number, to: number, size: number, still: number) =>
    Math.min(Math.max(still * (1 - scale), ROOM - from * scale), size - ROOM - to * scale);
  return { scale, x: place(left, right, width, 0), y: place(top, bottom, height, height * LINE) };
}
