export type Point = [x: number, y: number];
/** An upright rectangle. */
export type Box = [left: number, bottom: number, right: number, top: number];
/** From the measures of one thing to those of another: the six numbers that a PDF writes for it (ISO 32000-2, 8.3.3). */
export type Matrix = [number, number, number, number, number, number];

export const SAME: Matrix = [1, 0, 0, 1, 0, 0];

export const at = ([x, y]: Point, [a, b, c, d, e, f]: Matrix): Point => [a * x + c * y + e, b * x + d * y + f];

/** One after the other. */
export function times([a, b, c, d, e, f]: Matrix, then: Matrix): Matrix {
  const [g, h, i, j] = then;
  return [a * g + b * i, a * h + b * j, c * g + d * i, c * h + d * j, ...at([e, f], then)];
}

/** The way back. There is none from where everything ends up on one line. */
export function inverse([a, b, c, d, e, f]: Matrix): Matrix | undefined {
  const size = a * d - b * c;
  const back: Matrix = [d / size, -b / size, -c / size, a / size, (c * f - d * e) / size, (b * e - a * f) / size];
  return back.every(Number.isFinite) ? back : undefined;
}

export const corners = ([left, bottom, right, top]: Box): Point[] => [[left, bottom], [right, bottom], [right, top], [left, top]];

/** The smallest box that all of them are in. */
export function around(points: Point[]): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
}

/** Around what the box becomes. */
export const moved = (box: Box, matrix: Matrix): Box => around(corners(box).map((corner) => at(corner, matrix)));

/** What two boxes share, which may be nothing. */
export const overlap = (a: Box, b: Box): Box => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];

export const isEmpty = ([left, bottom, right, top]: Box): boolean => !(right > left && top > bottom);

export const holds = ([left, bottom, right, top]: Box, [x, y]: Point): boolean => x >= left && x <= right && y >= bottom && y <= top;
