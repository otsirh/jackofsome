import { expect, test } from 'vitest';
import {
  bounds, clipTo, constrain, dragHandle, handles, moveBy, nextStep, rectFrom, shapeAt, wholePixels,
  type AreaShape, type ArrowShape, type Shape, type StepShape, type TextShape,
} from '../src/shapes.ts';

const measure = (line: string, size: number) => line.length * size * 0.5;
const base = { color: '#f00', size: 4 };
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

test('step numbers continue from the highest', () => {
  expect(nextStep([])).toBe(1);
  expect(nextStep([step(1), step(4), box])).toBe(5);
});
