import type { Span } from '@jackofsome/image/blankJpeg';
import { around, cut, type Point, type Shape } from './geometry.ts';

/** Corners have been through several sums. What reaches less than this into a pixel does not show it. */
const SLIVER = 0.001;

/** What these shapes show of a picture of so many pixels. They are in the measures that it has where it is drawn: 1 wide and 1 high, with the first row at the top. */
export class Seen {
  /** Where the last of the rows that can be seen ends. */
  readonly bottom: number;
  private readonly areas: { shape: Shape; top: number; bottom: number }[];

  constructor(private readonly width: number, height: number, shapes: Shape[]) {
    this.areas = shapes.flatMap((one) => {
      const shape = one.map(([x, y]): Point => [x * width, (1 - y) * height]);
      const [left, top, right, bottom] = around(shape);
      // A picture that ends where the page begins has nothing on it.
      return right - left > SLIVER && bottom - top > SLIVER ? [{ shape, top: Math.floor(top + SLIVER), bottom: Math.ceil(bottom - SLIVER) }] : [];
    });
    this.bottom = Math.max(...this.areas.map(({ bottom }) => bottom));
  }

  /** The columns that can be seen in the rows from `top` up to `bottom`, from the left to the right, with so many pixels `more` on all sides. */
  columnsIn(top: number, bottom: number, more: number): Span[] {
    const [from, to] = [top - more, bottom + more];
    return this.areas.filter((area) => to > area.top && from < area.bottom).map(({ shape }): Span => {
      const [left, , right] = around(cut(cut(shape, ([, y]) => y - from), ([, y]) => to - y));
      return [Math.max(0, Math.floor(left + SLIVER) - more), Math.min(this.width, Math.ceil(right - SLIVER) + more)];
    }).sort(([left], [other]) => left - other);
  }
}
