import { fitBlock, roomFor, type MeasureLine, type TextBlock } from '@jackofsome/kit';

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
  /** What the three that it can have are multiples of: see `sizesOf()`. */
  unit: number;
}

export type ArrowShape = Base & { kind: 'arrow'; from: Point; to: Point };
export type AreaShape = Base & Rect & { kind: 'box' | 'ellipse' | 'marker' | 'hide' };
export type PenShape = Base & { kind: 'pen'; points: Point[] };
export type TextShape = Base & Point & {
  kind: 'text';
  text: string;
  /** What its lines have to fit into: where it ends, they go on in the next one. Without this, a line is as long as it was typed. */
  room?: Pick<Rect, 'width' | 'height'>;
};
export type StepShape = Base & Point & { kind: 'step'; number: number };
export type Shape = ArrowShape | AreaShape | PenShape | TextShape | StepShape;

/** The lines of a text, and how large they are in all. Passed in because only the browser can measure. */
export type MeasureText = (text: TextShape) => TextBlock;

export const fontSize = (shape: { size: number }) => shape.size * 6;
export const stepRadius = (shape: { size: number }) => shape.size * 4;
export const arrowHead = (shape: { size: number }) => shape.size * 5;

const ANY_ROOM = { width: Infinity, height: Infinity };
export const inLines = (text: TextShape, measure: MeasureLine): TextBlock => fitBlock(text.text, [fontSize(text)], text.room ?? ANY_ROOM, measure);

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

/** Whether any of it is in the picture, if only a line: an arrow that lies flat has no height. */
export function inSight({ x, y, width, height }: Rect, view: Rect): boolean {
  return x <= view.x + view.width && view.x <= x + width && y <= view.y + view.height && view.y <= y + height;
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
      const { width, height } = measure(shape);
      return { x: shape.x, y: shape.y, width, height };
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

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
/** A step by a key, as far as the limits let it go. What a mouse has left past them may stay there, and come back. */
const slide = (at: number, by: number, ...limits: [number, number]) => clamp(at + by, Math.min(at, ...limits), Math.max(at, ...limits));

/** Moved by the arrow keys, which stop at the edge of the picture: past it, nobody sees what they are moving. */
export function moveWithin(shape: Shape, by: Point, view: Rect, measure: MeasureText): Shape {
  const { x, y, width, height } = bounds(shape, measure);
  const dx = slide(x, by.x, view.x, view.x + view.width - width) - x;
  const dy = slide(y, by.y, view.y, view.y + view.height - height) - y;
  return dx === 0 && dy === 0 ? shape : moveBy(shape, dx, dy);
}

/** Moved to where all of it is in the picture, or its beginning if it is larger. */
export function bringInside(shape: Shape, view: Rect, measure: MeasureText): Shape {
  const { x, y, width, height } = bounds(shape, measure);
  return moveBy(
    shape,
    Math.max(view.x, Math.min(x, view.x + view.width - width)) - x,
    Math.max(view.y, Math.min(y, view.y + view.height - height)) - y,
  );
}

/**
 * A text in this size, with the room that its lines then have: up to the edge of the picture from where it is now. One that
 * has come to the edge already keeps the room that it has, so moving it does not break its lines anew. In larger letters
 * it takes more, as far as there is more.
 */
export function withRoom(text: TextShape, size: number, view: Rect, measure: MeasureText): TextShape {
  const isBroken = measure(text).next < Infinity;
  const width = roomFor(
    { toEdge: view.x + view.width - text.x, width: view.width }, fontSize({ size }),
    isBroken ? { room: text.room!.width, size: fontSize(text) } : undefined,
  );
  return { ...text, size, room: { width, height: view.height } };
}

/**
 * What comes of a text that is written here: all of it is in the picture, if there is room. So it moves away from the edges,
 * and if it is too high, it gets the next smaller one of these sizes.
 */
export function settle(text: TextShape, sizes: readonly number[], view: Rect, measure: MeasureText): TextShape {
  const smaller = sizes.filter((size) => size < text.size).sort((a, b) => b - a).map((size) => ({ ...text, size }));
  const fits = [text, ...smaller].find((text) => measure(text).isWhole) ?? smaller.at(-1) ?? text;
  return bringInside(fits, view, measure) as TextShape;
}

/** The shapes with this text among them, in its old place or on top of the others. One without letters is none of them. */
export function withText(shapes: Shape[], text: TextShape): Shape[] {
  const place = shapes.findIndex(({ id }) => id === text.id);
  const at = place < 0 ? shapes.length : place;
  return [...shapes.slice(0, at), ...(text.text ? [text] : []), ...shapes.slice(at + 1)];
}

/** Whether the same is seen of both. A text that is still being typed is another object every time that somebody looks. */
export const sameShapes = (some: Shape[], others: Shape[]): boolean =>
  some.length === others.length && some.every((shape, index) => shape === others[index] || JSON.stringify(shape) === JSON.stringify(others[index]));

/** What starts in the middle of what is seen when there is no mouse to draw it with, in pixels of the screen. */
const START = {
  arrow: { width: 120, height: 80 }, box: { width: 180, height: 110 }, ellipse: { width: 180, height: 110 },
  marker: { width: 170, height: 36 }, hide: { width: 170, height: 36 },
};

/** A shape to be moved and sized from there on. `pixel` is how much of the picture a pixel of the screen shows. */
export function startShape(base: Base, kind: keyof typeof START, middle: Point, view: Rect, pixel: number): ArrowShape | AreaShape {
  const width = Math.min(START[kind].width * pixel, view.width);
  const height = Math.min(START[kind].height * pixel, view.height);
  const x = middle.x - width / 2;
  const y = middle.y - height / 2;
  if (kind === 'arrow') return { ...base, kind, from: { x, y: y + height }, to: { x: x + width, y } };
  return { ...base, kind, x, y, width, height };
}

/** Points the user can drag to change the shape. */
export function handles(shape: Shape): Point[] {
  if (shape.kind === 'arrow') return [shape.from, shape.to];
  if (!isArea(shape)) return [];
  const { x, y, width, height } = shape;
  return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
}

/** Which of them a press means, or -1. In a low box and a short arrow several are within reach, above all of a finger. */
export function handleAt(shape: Shape, point: Point, reach: number): number {
  const distances = handles(shape).map(({ x, y }) => Math.hypot(x - point.x, y - point.y));
  const nearest = Math.min(...distances);
  return nearest <= reach ? distances.indexOf(nearest) : -1;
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

/**
 * With one of these points moved by the arrow keys. It stays in the picture. A corner also stays on its side of the
 * opposite one, at least `smallest` away: past it, it would be another corner than the one in the hand.
 */
export function moveHandle(shape: Shape, index: number, by: Point, view: Rect, smallest: number): Shape {
  const from = handles(shape)[index]!;
  const limits = { left: view.x, top: view.y, right: view.x + view.width, bottom: view.y + view.height };
  if (isArea(shape)) {
    const opposite = handles(shape)[(index + 2) % 4]!;
    if (index === 1 || index === 2) limits.left = opposite.x + smallest;
    else limits.right = opposite.x - smallest;
    if (index >= 2) limits.top = opposite.y + smallest;
    else limits.bottom = opposite.y - smallest;
  }
  const to = { x: slide(from.x, by.x, limits.left, limits.right), y: slide(from.y, by.y, limits.top, limits.bottom) };
  return to.x === from.x && to.y === from.y ? shape : dragHandle(shape, index, to, false);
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
