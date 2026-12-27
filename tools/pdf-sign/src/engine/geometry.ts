import type { Box } from '@jackofsome/pdf/over';
import type { Matrix, Rect } from './types.ts';

export type Point = [x: number, y: number];

/** The matrix that applies `inner` first and `outer` second (PDF convention). */
export function multiply(outer: Matrix, inner: Matrix): Matrix {
  const [a, b, c, d, e, f] = outer;
  const [g, h, i, j, k, l] = inner;
  return [
    a * g + c * h, b * g + d * h,
    a * i + c * j, b * i + d * j,
    a * k + c * l + e, b * k + d * l + f,
  ];
}

/** Where a point is in other measures. */
export const pointIn = (matrix: Matrix, x: number, y: number): Point => multiply(matrix, [1, 0, 0, 1, x, y]).slice(4) as Point;

/** Where a place is in measures that may be turned by a quarter, and count upwards: its left and lower edge, and its right and upper one. */
export function boxIn(matrix: Matrix, { x, y, width, height }: Rect): Box {
  const [[a, b], [c, d]] = [pointIn(matrix, x, y), pointIn(matrix, x + width, y + height)];
  return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
}

export function invert([a, b, c, d, e, f]: Matrix): Matrix {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}
