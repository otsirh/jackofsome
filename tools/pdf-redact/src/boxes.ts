/**
 * All positions are in points of the page as the reader sees it, after rotation
 * and cropping: from its top left corner, y pointing down.
 */
export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Point, Size {}

/** A part of one page that is to be covered. */
export interface Box extends Rect {
  id: string;
  /** Zero-based. */
  page: number;
}

export function rectFrom(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

/** The part of the rectangle that is on the page. */
export function clipTo(rect: Rect, page: Size): Rect {
  const x = Math.max(rect.x, 0);
  const y = Math.max(rect.y, 0);
  return {
    x, y,
    width: Math.max(0, Math.min(rect.x + rect.width, page.width) - x),
    height: Math.max(0, Math.min(rect.y + rect.height, page.height) - y),
  };
}

/** Moved, but never off the page. */
export function moveWithin(rect: Rect, dx: number, dy: number, page: Size): Rect {
  const within = (value: number, most: number) => Math.max(0, Math.min(most, value));
  return { ...rect, x: within(rect.x + dx, page.width - rect.width), y: within(rect.y + dy, page.height - rect.height) };
}

/** Clockwise from the top left. */
export function corners({ x, y, width, height }: Rect): [Point, Point, Point, Point] {
  return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
}

/** With one corner dragged to a new place. The opposite corner stays where it is. */
export function dragCorner(rect: Rect, index: number, to: Point, page: Size): Rect {
  return clipTo(rectFrom(corners(rect)[(index + 2) % 4]!, to), page);
}

export function overlap(a: Rect, b: Rect): Size {
  return {
    width: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
    height: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
  };
}
