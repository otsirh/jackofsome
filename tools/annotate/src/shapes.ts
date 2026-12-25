/** Everything is in pixels of the original image, so what is saved does not depend on the screen. */
export interface Point {
  x: number;
  y: number;
}

export interface Rect extends Point {
  width: number;
  height: number;
}

interface Base {
  id: string;
  color: string;
  /** Stroke width; text and number sizes follow from it. */
  size: number;
}

export type ArrowShape = Base & { kind: 'arrow'; from: Point; to: Point };
export type AreaShape = Base & Rect & { kind: 'box' | 'ellipse' | 'marker' | 'hide' };
export type PenShape = Base & { kind: 'pen'; points: Point[] };
export type TextShape = Base & Point & { kind: 'text'; text: string };
export type StepShape = Base & Point & { kind: 'step'; number: number };
export type Shape = ArrowShape | AreaShape | PenShape | TextShape | StepShape;

/** Width of a line of text at a font size. Passed in because only the browser can measure. */
export type MeasureText = (line: string, fontSize: number) => number;

export const LINE_HEIGHT = 1.2;
export const fontSize = (shape: { size: number }) => shape.size * 6;
export const stepRadius = (shape: { size: number }) => shape.size * 4;
export const arrowHead = (shape: { size: number }) => shape.size * 5;

export function isArea(shape: Shape): shape is AreaShape {
  return shape.kind === 'box' || shape.kind === 'ellipse' || shape.kind === 'marker' || shape.kind === 'hide';
}

export function rectFrom(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

export function clipTo(rect: Rect, limits: Rect): Rect {
  const x = Math.max(rect.x, limits.x);
  const y = Math.max(rect.y, limits.y);
  return {
    x, y,
    width: Math.max(0, Math.min(rect.x + rect.width, limits.x + limits.width) - x),
    height: Math.max(0, Math.min(rect.y + rect.height, limits.y + limits.height) - y),
  };
}

/** The whole pixels that an area touches. */
export function wholePixels({ x, y, width, height }: Rect): Rect {
  const left = Math.floor(x);
  const top = Math.floor(y);
  return { x: left, y: top, width: Math.ceil(x + width) - left, height: Math.ceil(y + height) - top };
}

/** The end point moved so the drag makes a square, or a line at a multiple of 45°. */
export function constrain(from: Point, to: Point, as: 'square' | 'angle'): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (as === 'square') {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return { x: from.x + side * (dx < 0 ? -1 : 1), y: from.y + side * (dy < 0 ? -1 : 1) };
  }
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const length = Math.hypot(dx, dy);
  return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
}

export function bounds(shape: Shape, measure: MeasureText): Rect {
  switch (shape.kind) {
    case 'arrow':
      return rectFrom(shape.from, shape.to);
    case 'pen': {
      const xs = shape.points.map((point) => point.x);
      const ys = shape.points.map((point) => point.y);
      const left = xs.reduce((a, b) => Math.min(a, b));
      const top = ys.reduce((a, b) => Math.min(a, b));
      return { x: left, y: top, width: xs.reduce((a, b) => Math.max(a, b)) - left, height: ys.reduce((a, b) => Math.max(a, b)) - top };
    }
    case 'text': {
      const lines = shape.text.split('\n');
      const size = fontSize(shape);
      return { x: shape.x, y: shape.y, width: Math.max(...lines.map((line) => measure(line, size))), height: lines.length * size * LINE_HEIGHT };
    }
    case 'step': {
      const radius = stepRadius(shape);
      return { x: shape.x - radius, y: shape.y - radius, width: radius * 2, height: radius * 2 };
    }
    default:
      return { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
  }
}

export function moveBy(shape: Shape, dx: number, dy: number): Shape {
  const shift = (point: Point): Point => ({ x: point.x + dx, y: point.y + dy });
  if (shape.kind === 'arrow') return { ...shape, from: shift(shape.from), to: shift(shape.to) };
  if (shape.kind === 'pen') return { ...shape, points: shape.points.map(shift) };
  return { ...shape, ...shift(shape) };
}

/** Points the user can drag to change the shape. */
export function handles(shape: Shape): Point[] {
  if (shape.kind === 'arrow') return [shape.from, shape.to];
  if (!isArea(shape)) return [];
  const { x, y, width, height } = shape;
  return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
}

export function dragHandle(shape: Shape, index: number, to: Point, straight: boolean): Shape {
  if (shape.kind === 'arrow') {
    const other = index === 0 ? shape.to : shape.from;
    const point = straight ? constrain(other, to, 'angle') : to;
    return index === 0 ? { ...shape, from: point } : { ...shape, to: point };
  }
  if (!isArea(shape)) return shape;
  const opposite = handles(shape)[(index + 2) % 4]!;
  return { ...shape, ...rectFrom(opposite, straight ? constrain(opposite, to, 'square') : to) };
}

const inside = (point: Point, rect: Rect, margin: number) =>
  point.x >= rect.x - margin && point.x <= rect.x + rect.width + margin &&
  point.y >= rect.y - margin && point.y <= rect.y + rect.height + margin;

function toSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length));
  return Math.hypot(point.x - a.x - along * dx, point.y - a.y - along * dy);
}

export function touches(shape: Shape, point: Point, tolerance: number, measure: MeasureText): boolean {
  const reach = tolerance + shape.size / 2;
  if (shape.kind === 'arrow') return toSegment(point, shape.from, shape.to) <= reach;
  if (shape.kind === 'pen') {
    return shape.points.some((end, index) => toSegment(point, shape.points[Math.max(0, index - 1)]!, end) <= reach);
  }
  return inside(point, bounds(shape, measure), reach);
}

/** The shape under the pointer. Large outlines give way to anything lying inside them. */
export function shapeAt(shapes: Shape[], point: Point, tolerance: number, measure: MeasureText): Shape | null {
  const found = shapes.filter((shape) => touches(shape, point, tolerance, measure)).reverse();
  const hollow = (shape: Shape) => {
    if (shape.kind !== 'box' && shape.kind !== 'ellipse') return false;
    const margin = -(tolerance + shape.size / 2);
    return inside(point, shape, margin);
  };
  return found.find((shape) => !hollow(shape)) ?? found[0] ?? null;
}

export function nextStep(shapes: Shape[]): number {
  return shapes.reduce((highest, shape) => (shape.kind === 'step' ? Math.max(highest, shape.number) : highest), 0) + 1;
}
