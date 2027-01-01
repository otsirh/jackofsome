import { describe, expect, test } from 'vitest';
import {
  bounds, bringInside, clipTo, constrain, dragHandle, handleAt, handles, inLines, inSight, moveBy, moveHandle, moveWithin, nextStep, rectFrom, sameShapes,
  shapeAt, startShape, wholePixels, withText, type AreaShape, type ArrowShape, type Shape, type StepShape, type TextShape,
} from '../src/shapes.ts';

const measure = (text: TextShape) => inLines(text, (line, size) => line.length * size * 0.5);
const base = { color: '#f00', size: 4, unit: 1 };
const box: AreaShape = { ...base, id: 'box', kind: 'box', x: 100, y: 100, width: 200, height: 100 };
const arrow: ArrowShape = { ...base, id: 'arrow', kind: 'arrow', from: { x: 0, y: 0 }, to: { x: 100, y: 0 } };
const text: TextShape = { ...base, id: 'text', kind: 'text', x: 150, y: 120, text: 'аб\nвгд' };
const step = (number: number): StepShape => ({ ...base, id: `s${number}`, kind: 'step', x: 0, y: 0, number });

test('a rectangle is the same whichever corner the drag starts from', () => {
  const expected = { x: 10, y: 20, width: 30, height: 40 };
  expect(rectFrom({ x: 10, y: 20 }, { x: 40, y: 60 })).toEqual(expected);
  expect(rectFrom({ x: 40, y: 20 }, { x: 10, y: 60 })).toEqual(expected);
});

test('a crop never reaches outside the image', () => {
  expect(clipTo({ x: -10, y: 5, width: 50, height: 500 }, { x: 0, y: 0, width: 100, height: 100 })).toEqual({ x: 0, y: 5, width: 40, height: 95 });
  expect(clipTo({ x: 200, y: 0, width: 5, height: 5 }, { x: 0, y: 0, width: 100, height: 100 }).width).toBe(0);
});

test('what was cropped away is out of sight, and an arrow that lies flat is not', () => {
  const view = { x: 50, y: 0, width: 100, height: 100 };
  expect(inSight(bounds(arrow, measure), view)).toBe(true);
  expect(inSight(bounds(box, measure), view)).toBe(true);
  expect(inSight(bounds(moveBy(box, 51, 0), measure), view)).toBe(false);
  expect(inSight(bounds(moveBy(arrow, 0, -1), measure), view)).toBe(false);
});

test('the whole pixels of an area are all that it touches', () => {
  expect(wholePixels({ x: 20.9, y: 30.1, width: 40.2, height: 9.8 })).toEqual({ x: 20, y: 30, width: 42, height: 10 });
  expect(wholePixels({ x: -3.5, y: 7, width: 2, height: 5 })).toEqual({ x: -4, y: 7, width: 3, height: 5 });
});

test('shift gives squares and straight lines', () => {
  expect(constrain({ x: 0, y: 0 }, { x: -30, y: 10 }, 'square')).toEqual({ x: -30, y: 30 });
  const point = constrain({ x: 0, y: 0 }, { x: 100, y: 8 }, 'angle');
  expect(point.y).toBeCloseTo(0);
});

test('dragging a corner past the opposite one turns the box over', () => {
  expect(dragHandle(box, 0, { x: 400, y: 300 }, false)).toMatchObject({ x: 300, y: 200, width: 100, height: 100 });
  expect(handles(arrow)).toHaveLength(2);
  expect(dragHandle(arrow, 1, { x: 5, y: 6 }, false)).toMatchObject({ from: { x: 0, y: 0 }, to: { x: 5, y: 6 } });
});

test('of several corners within reach of a finger, the nearest is taken', () => {
  const low: AreaShape = { ...box, height: 10 };
  handles(low).forEach((corner, index) => expect(handleAt(low, { x: corner.x + 2, y: corner.y + 2 }, 18)).toBe(index));
  expect(handleAt(low, { x: 200, y: 105 }, 18)).toBe(-1);
  expect(handleAt(text, text, 18)).toBe(-1);
});

test('text bounds cover its longest line and all of its lines', () => {
  expect(bounds(text, measure)).toEqual({ x: 150, y: 120, width: 36, height: 57.599999999999994 });
});

test('text inside a box can be picked, and so can the box itself', () => {
  const pick = (shapes: Shape[], x: number, y: number) => shapeAt(shapes, { x, y }, 5, measure)?.id ?? null;
  expect(pick([text, box], 160, 130)).toBe('text');
  expect(pick([text, box], 100, 150)).toBe('box');
  expect(pick([text, box], 280, 150)).toBe('box');
  expect(pick([arrow], 50, 6)).toBe('arrow');
  expect(pick([arrow], 50, 30)).toBeNull();
});

test('moving keeps the shape of everything', () => {
  expect(moveBy(arrow, 5, 5)).toMatchObject({ from: { x: 5, y: 5 }, to: { x: 105, y: 5 } });
  expect(moveBy(box, -100, 0)).toMatchObject({ x: 0, y: 100, width: 200 });
});

describe('with the arrow keys', () => {
  const view = { x: 50, y: 20, width: 400, height: 300 };

  test('nothing leaves the picture, and a step that goes nowhere is none', () => {
    expect(moveWithin(box, { x: 7, y: -3 }, view, measure)).toMatchObject({ x: 107, y: 97, width: 200, height: 100 });
    const atEdge = moveWithin(box, { x: -999, y: 999 }, view, measure);
    expect(atEdge).toMatchObject({ x: 50, y: 220 });
    expect(moveWithin(atEdge, { x: -1, y: 1 }, view, measure)).toBe(atEdge);
    // One of the two ways is still open.
    expect(moveWithin(atEdge, { x: -1, y: -1 }, view, measure)).toMatchObject({ x: 50, y: 219 });
    // A number is held by its middle, and stops when its rim does.
    expect(moveWithin({ ...step(1), x: 100, y: 100 }, { x: -999, y: 0 }, view, measure)).toMatchObject({ x: 66, y: 100 });
  });

  test('what a mouse has left across the edge goes no further, and comes back', () => {
    const across: AreaShape = { ...box, x: 0 };
    expect(moveWithin(across, { x: -5, y: 0 }, view, measure)).toBe(across);
    expect(moveWithin(across, { x: 5, y: 0 }, view, measure)).toMatchObject({ x: 5 });
    // Wider than the picture: it can be moved for as long as it still covers it.
    const wide: AreaShape = { ...box, x: 40, width: 500 };
    expect(moveWithin(wide, { x: -999, y: 0 }, view, measure)).toMatchObject({ x: -50 });
    expect(moveWithin(wide, { x: 999, y: 0 }, view, measure)).toMatchObject({ x: 50 });
  });

  test('a corner stays in the picture and on its side of the opposite one', () => {
    expect(moveHandle(box, 0, { x: 10, y: -10 }, view, 8)).toMatchObject({ x: 110, y: 90, width: 190, height: 110 });
    expect(moveHandle(box, 0, { x: 999, y: 999 }, view, 8)).toMatchObject({ x: 292, y: 192, width: 8, height: 8 });
    expect(moveHandle(box, 1, { x: -999, y: -999 }, view, 8)).toMatchObject({ x: 100, y: 20, width: 8, height: 180 });
    expect(moveHandle(box, 2, { x: 999, y: 999 }, view, 8)).toMatchObject({ x: 100, y: 100, width: 350, height: 220 });
    expect(moveHandle(box, 3, { x: -999, y: -999 }, view, 8)).toMatchObject({ x: 50, y: 100, width: 250, height: 8 });
    // A line drawn as a box has no width, and its right side is still the right one.
    const line: AreaShape = { ...box, width: 0 };
    expect(moveHandle(line, 1, { x: 10, y: 0 }, view, 8)).toMatchObject({ x: 100, width: 10 });
    expect(moveHandle(line, 1, { x: -10, y: 0 }, view, 8)).toBe(line);
  });

  test('the ends of an arrow go anywhere in the picture', () => {
    const inside: ArrowShape = { ...arrow, from: { x: 100, y: 200 }, to: { x: 200, y: 100 } };
    expect(moveHandle(inside, 1, { x: -150, y: 150 }, view, 8)).toMatchObject({ from: { x: 100, y: 200 }, to: { x: 50, y: 250 } });
    expect(moveHandle(inside, 0, { x: 0, y: 999 }, view, 8)).toMatchObject({ from: { x: 100, y: 320 }, to: { x: 200, y: 100 } });
  });

  test('a new one starts around the middle, no larger than the picture, and whole in it', () => {
    const middle = { x: 250, y: 170 };
    const start = (kind: Parameters<typeof startShape>[1], pixel: number) => startShape({ ...base, id: 'new' }, kind, middle, view, pixel);
    expect(start('hide', 2)).toMatchObject({ kind: 'hide', x: 80, y: 134, width: 340, height: 72 });
    expect(start('arrow', 1)).toMatchObject({ from: { x: 190, y: 210 }, to: { x: 310, y: 130 } });
    expect(start('box', 10)).toMatchObject({ x: 50, y: 20, width: 400, height: 300 });
    const high = moveBy(start('arrow', 1), 0, -150);
    expect(bringInside(high, view, measure)).toMatchObject({ from: { x: 190, y: 100 }, to: { x: 310, y: 20 } });
    // A line that is longer than the picture shows where it begins.
    expect(bringInside({ ...text, x: 300, text: 'x'.repeat(50) }, view, measure)).toMatchObject({ x: 50, y: 120 });
  });
});

test('a text that is still being typed is where it will be once it is done', () => {
  const longer = { ...text, text: 'аб\nвгд е' };
  expect(withText([box, text, arrow], longer)).toEqual([box, longer, arrow]);
  expect(withText([box, arrow], longer)).toEqual([box, arrow, longer]);
  // Emptied, it goes, and a new one that nobody has written anything into does not come.
  expect(withText([box, text, arrow], { ...text, text: '' })).toEqual([box, arrow]);
  expect(withText([box, arrow], { ...text, text: '' })).toEqual([box, arrow]);
});

test('two pictures are the same if the same is seen of them, and in the same order', () => {
  expect(sameShapes([box, text], [box, { ...text }])).toBe(true);
  for (const others of [[box], [box, text, arrow], [text, box], [box, { ...text, text: 'аб' }], [box, { ...text, color: '#00f' }]]) {
    expect(sameShapes([box, text], others)).toBe(false);
  }
});

test('step numbers continue from the highest', () => {
  expect(nextStep([])).toBe(1);
  expect(nextStep([step(1), step(4), box])).toBe(5);
});
