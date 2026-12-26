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

/** Something that must not show on a page, and the part of the page that shows what it belongs to: only there it could. */
export interface Beyond {
  /** This may lie outside the page. */
  hidden: Rect;
  seen: Rect;
  /** If it belongs to a picture, where all of that is, or would be. */
  picture?: Rect;
}

/** A part of a page that is to be covered. */
export interface Cover extends Rect {
  /** The text it goes over, if it was the tool that found where to put it. */
  says?: string;
}

export interface Box extends Cover {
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

/** What the two share. Below zero, it is how far apart they are. */
export function overlap(a: Rect, b: Rect): Size {
  return {
    width: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
    height: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
  };
}

/** The smallest one that both are in. */
export function around(a: Rect, b: Rect): Rect {
  return rectFrom(
    { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
    { x: Math.max(a.x + a.width, b.x + b.width), y: Math.max(a.y + a.height, b.y + b.height) },
  );
}

/** Whether all of one is in the other. */
export const isWithin = (rect: Rect, other: Rect): boolean =>
  rect.x >= other.x && rect.y >= other.y && rect.x + rect.width <= other.x + other.width && rect.y + rect.height <= other.y + other.height;

/** The part of a letter's room that it does not share with the lines above and below: without the parts for accents and tails. */
export function innerOf({ x, y, width, height }: Rect): Rect {
  const edge = Math.min(width, height) / 4;
  return { x: x + edge, y: y + edge, width: width - edge * 2, height: height - edge * 2 };
}

/** Whether a box is over the middle of something. */
export function covers(box: Rect, { x, y, width, height }: Rect): boolean {
  const [across, down] = [x + width / 2, y + height / 2];
  return across >= box.x && across <= box.x + box.width && down >= box.y && down <= box.y + box.height;
}
