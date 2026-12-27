import { PDFRawStream, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { isDrawn, isPicture, shownBox, stepsIn, stepsOn, type Drawn, type Painted, type Step } from './drawn.ts';
import { around, corners, isEmpty, meet, moved, overlap, widthOf, type Box, type Point, type Shape } from './geometry.ts';

/** With more drawings on it than this, a page is no document any more, or one that draws itself without end. */
export const MOST = 20_000;
/** The edge of a page or a picture is seldom where it should be to the last point. Nothing can be read in what is as narrow as this. */
export const SLACK = 1;
/** Where something drawn in strips is cut, one ends about where the next begins. What is as narrow as this is no gap between them. */
export const SEAM = 0.1;

/** Something that may hide what was there before it, and how far it goes. */
interface Top {
  step: Step;
  box: Box;
}

/** What a page paints, one thing on top of another. It is read once, and only as far as somebody asks for it. */
export class Stack {
  private readonly known = new Map<Drawn | undefined, readonly Step[]>();
  private readonly tops = new Map<Drawn | undefined, readonly Top[]>();
  private readonly inks = new Map<Drawn, Shape[]>();

  /** What the page shows of its paper. */
  readonly sheet: Box;

  constructor(private readonly page: PDFPageLeaf) {
    this.sheet = shownBox(page);
  }

  /** What comes onto the page, or into a drawing on it, one after another. Throws if that cannot be read. */
  private in(drawing?: Drawn): readonly Step[] {
    const known = this.known.get(drawing);
    if (known) return known;
    for (let around = drawing?.within; around; around = around.within) if (around.object === drawing!.object) throw new Error('A drawing draws itself');
    if (this.known.size > MOST) throw new Error('Too much is drawn on this page');
    const steps = [...(drawing ? stepsIn(drawing) : stepsOn(this.page))];
    this.known.set(drawing, steps);
    return steps;
  }

  /** What is drawn there. */
  drawnIn(drawing?: Drawn): Drawn[] {
    return this.in(drawing).filter(isDrawn);
  }

  /** Where a drawing or a content paints something by itself. The pictures and drawings in it are for others to ask about. */
  inkOf(drawn: Drawn): Shape[] {
    const known = this.inks.get(drawn);
    if (known) return known;
    let steps = this.in(drawn.kind === 'content' ? undefined : drawn);
    if (drawn.kind === 'content') {
      // The parts of a content stand in the list as well, each as far on as it goes.
      const before = steps.filter(({ kind, at }) => kind === 'content' && at < drawn.at).at(-1)?.at ?? 0;
      steps = steps.filter(({ at }) => at > before && at <= drawn.at);
    }
    const ink = steps.flatMap((step) => {
      const what = isDrawn(step) ? undefined : step.what();
      return isDrawn(step) || (what instanceof PDFRawStream && isPicture(what)) ? [] : step.shapes();
    });
    this.inks.set(drawn, ink);
    return ink;
  }

  /** All that comes after something and over its place: whatever is painted there, and the drawings that it is in. Of what `isKnown`, nothing is looked at. Throws if some of it cannot be read. */
  *over(thing: Drawn, place: Box, isKnown: (step: Step) => boolean = () => false): Generator<Step> {
    for (let one: Drawn | undefined = thing; one; one = one.within) {
      for (const top of this.topsIn(one.within)) {
        // What a mask lets through is all that can be seen of the mask.
        if (top.step.at > one.at && meet(top.box, place) && !(one.mask && top.step.limits.includes(one.mask))) yield* this.partsOf(top.step, place, isKnown);
      }
    }
  }

  /** What there is of a drawing in some place: it, and all that is painted in it there. Of what `isKnown`, nothing is looked at. Throws if some of it cannot be read. */
  *partsOf(step: Step, place: Box, isKnown: (step: Step) => boolean = () => false): Generator<Step> {
    if (isKnown(step)) return;
    yield step;
    if (!isDrawn(step)) return;
    for (const top of this.topsIn(step)) if (meet(top.box, place)) yield* this.partsOf(top.step, place, isKnown);
  }

  /** All that is painted or written in a drawing, one after another, also by the drawings in it. Of each it says which command of this drawing it comes from. */
  *allIn(drawing: Drawn, from?: number): Generator<Painted> {
    for (const step of this.in(drawing)) {
      const at = from ?? step.at;
      if (!isDrawn(step)) yield { ...step, at };
      else if (step.kind === 'drawing' && !step.mask) yield* this.allIn(step, at);
    }
  }

  private topsIn(drawing?: Drawn): readonly Top[] {
    const known = this.tops.get(drawing);
    if (known) return known;
    const tops = this.in(drawing).flatMap((step): Top[] => {
      // The parts of a content stand beside it in the list, and what is filled with a pattern does as well.
      if (isDrawn(step) ? step.kind !== 'drawing' || step.mask : step.kind !== 'paint') return [];
      const box = isDrawn(step) && step.edges ? overlap(step.box, moved(step.edges, step.matrix)) : step.box;
      return isEmpty(box) ? [] : [{ step, box }];
    });
    this.tops.set(drawing, tops);
    return tops;
  }
}

/** The shapes of all that hides something among these steps. */
export const hiding = (steps: Iterable<Step>, thin?: number): Generator<Shape> => solid(shapesOf(steps), thin);

function* shapesOf(steps: Iterable<Step>): Generator<Shape> {
  for (const step of steps) if (step.kind === 'paint') yield* step.shapes();
}

/** Those of these shapes that hide something. A line does not, but several side by side do. One counts as a line if it is not wider than `thin`. */
export function* solid(shapes: Iterable<Shape>, thin = LINE): Generator<Shape> {
  const lines: Shape[] = [];
  for (const shape of shapes) {
    const width = widthOf(shape);
    if (width > thin) yield shape;
    else if (width > 0) lines.push(shape);
  }
  // Twice, because small squares make lines first.
  for (const band of bandsOf(bandsOf(lines))) if (widthOf(band) > thin) yield band;
}

/** A line of a point is a little wider than that, once its numbers have been rounded. */
const LINE = SLACK + SEAM;

/** The same lines, but as one wherever several of the same length lie side by side: many programs draw colours that run into one another strip by strip. */
function bandsOf(lines: Shape[]): Shape[] {
  interface Line { way: Point; along: [number, number]; aside: [number, number] }
  const alike = new Map<string, Line[]>();
  for (const line of lines) {
    const [across, up] = line.map(([x, y], index): Point => [line[(index + 1) % line.length]![0] - x, line[(index + 1) % line.length]![1] - y])
      .reduce((long, side) => (Math.hypot(...side) > Math.hypot(...long) ? side : long));
    const length = (across < 0 || (across === 0 && up < 0) ? -1 : 1) * Math.hypot(across, up);
    const [x, y] = [across / length, up / length];
    const [left, bottom, right, top] = around(line.map((corner) => [corner[0] * x + corner[1] * y, corner[1] * x - corner[0] * y]));
    const key = [x.toFixed(2), y.toFixed(2), Math.round(left), Math.round(right)].join();
    const others = alike.get(key);
    const one: Line = { way: [x, y], along: [left, right], aside: [bottom, top] };
    if (others) others.push(one);
    else alike.set(key, [one]);
  }
  return [...alike.values()].flatMap((all) => {
    const bands: Line[] = [];
    for (const line of all.sort((one, other) => one.aside[0] - other.aside[0])) {
      const last = bands.at(-1);
      if (last && line.aside[0] <= last.aside[1] + SEAM) last.aside[1] = Math.max(last.aside[1], line.aside[1]);
      else bands.push(line);
    }
    return bands.map(({ way: [x, y], along: [from, to], aside: [near, far] }) => corners([from, near, to, far]).map(([a, b]): Point => [a * x - b * y, a * y + b * x]));
  });
}

/** Nobody looks at more pieces than this. */
const PIECES = 1000;

/** What none of these shapes could hide of a box, in pieces. If they cut it up into too many, only what is beside all of them. */
export function openIn(box: Box, shapes: Iterable<Shape>): Box[] {
  let pieces = [box];
  let all: Point[] = [];
  for (const shape of shapes) {
    const other = around(shape);
    all = corners(around([...all, ...shape]));
    if (pieces.length > PIECES) continue;
    pieces = pieces.flatMap((piece) => {
      const [left, bottom, right, top] = piece;
      const [from, low, to, high] = overlap(piece, other);
      if (isEmpty([from, low, to, high])) return [piece];
      return ([[left, bottom, right, low], [left, high, right, top], [left, low, from, high], [to, low, right, high]] as Box[]).filter((rest) => !isEmpty(rest));
    });
  }
  return pieces.length > PIECES ? openIn(box, [all]) : pieces;
}
