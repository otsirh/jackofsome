import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { bounds, fontSize, inLines, moveBy, moveWithin, settle, withRoom, type TextShape } from '../src/shapes.ts';
import { open, pageWithRoomFor } from './page.ts';

// A text that comes to the edge of the picture goes on in the next line. How the lines are broken is in
// `packages/kit/test/textBlock.test.ts`.

/** Every letter is half as wide as it is high. */
const measure = (text: TextShape) => inLines(text, (line, size) => line.length * size * 0.5);
/** Small, medium and large. The letters are 15, 24 and 42 pixels high, so 7.5, 12 and 21 wide. */
const [SMALL, MEDIUM, LARGE] = [2.5, 4, 7];
const SIZES = [SMALL, MEDIUM, LARGE];
const picture = { x: 0, y: 0, width: 1200, height: 800 };
const WORDS = 'aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll mmmm';

const placed = (at: { x: number; y: number }, size = MEDIUM): TextShape => ({ id: 'text', kind: 'text', color: '#e0261b', size, unit: 1, ...at, text: '' });
/** What comes of a text that is written there: with every letter it gets the room that there is from where it was before. */
const written = (at: { x: number; y: number }, text: string, size = MEDIUM, view = picture) =>
  settle({ ...withRoom(placed(at, size), size, view, measure), text }, SIZES, view, measure);
const linesOf = (text: TextShape) => measure(text).lines.map((line) => line.trimEnd());
const bottomOf = (text: TextShape) => text.y + measure(text).height;

describe('a text that comes to the edge of the picture', () => {
  test('goes on in the next line, from where it was begun', () => {
    // From here to the edge there is room for 35 letters.
    const text = written({ x: 780, y: 50 }, WORDS);
    expect(linesOf(text)).toEqual(['aaaa bbbb cccc dddd eeee ffff gggg', 'hhhh iiii jjjj kkkk llll mmmm']);
    expect(text).toMatchObject({ x: 780, y: 50, size: MEDIUM });
  });

  test('stays as it is while it is short, and where a person breaks a line, it stays broken', () => {
    expect(written({ x: 100, y: 50 }, 'aaaa\n\nbbbb')).toMatchObject({ x: 100, y: 50 });
    expect(linesOf(written({ x: 100, y: 50 }, 'aaaa\n\nbbbb'))).toEqual(['aaaa', '', 'bbbb']);
  });

  test('moves to the left first, as long as its lines would be too short to read', () => {
    // Some thirty letters have room in 16 times the size of the letters. The text ends at the edge.
    expect(written({ x: 1190, y: 50 }, 'aaaa')).toMatchObject({ x: 1152 });
    const text = written({ x: 1190, y: 50 }, WORDS);
    expect(linesOf(text)[0]).toBe('aaaa bbbb cccc dddd eeee ffff');
    expect(bounds(text, measure).x + bounds(text, measure).width).toBeCloseTo(1200);
  });

  test('is inside the part of the picture that is left after a crop', () => {
    const view = { x: 1000, y: 500, width: 1200, height: 800 };
    const text = written({ x: 1780, y: 550 }, WORDS, MEDIUM, view);
    expect(linesOf(text)).toHaveLength(2);
    expect(text).toMatchObject({ x: 1780, y: 550 });
  });

  test('moves up at the lower edge, and starts at the upper one', () => {
    const low = written({ x: 0, y: 790 }, `${WORDS} ${WORDS}`);
    expect(bottomOf(low)).toBeCloseTo(800);
    expect(written({ x: 0, y: -8 }, 'aaaa').y).toBe(0);
  });
});

describe('a text that is too high for the picture', () => {
  test('has the next smaller letters in which it fits, and in the smallest its end is missing', () => {
    const long = (times: number) => written({ x: 0, y: 0 }, `${WORDS} `.repeat(times), LARGE);
    // The picture has 15 lines for 57 large letters, or 27 for 100 medium ones, or 44 for 160 small ones.
    expect(long(5)).toMatchObject({ size: LARGE });
    expect(long(20)).toMatchObject({ size: MEDIUM });
    expect(long(60)).toMatchObject({ size: SMALL });
    for (const times of [5, 20, 60]) expect(measure(long(times))).toMatchObject({ isWhole: true });
    const longer = long(200);
    expect(longer).toMatchObject({ size: SMALL, y: 0 });
    expect(measure(longer).isWhole).toBe(false);
    expect(bottomOf(longer)).toBeLessThanOrEqual(800);
  });

  test('does not get smaller for its length alone', () => {
    expect(written({ x: 1190, y: 0 }, WORDS, LARGE)).toMatchObject({ size: LARGE });
  });
});

describe('a text in several lines', () => {
  const text = written({ x: 780, y: 50 }, WORDS);
  const lines = linesOf(text);

  test('keeps them wherever it is moved', () => {
    expect(linesOf(moveBy(text, -250, 200) as TextShape)).toEqual(lines);
    expect(linesOf(moveBy(text, 200, 0) as TextShape)).toEqual(lines);
    expect(linesOf(moveWithin(text, { x: -999, y: 0 }, picture, measure) as TextShape)).toEqual(lines);
  });

  test('keeps them when it is written on after that', () => {
    const moved = moveBy(text, -250, 0) as TextShape;
    expect(linesOf(settle({ ...withRoom(moved, MEDIUM, picture, measure), text: `${WORDS} nnnn oooo` }, SIZES, picture, measure))).toEqual([
      lines[0], `${lines[1]} nnnn`, 'oooo',
    ]);
  });

  test('keeps them in smaller letters, and has others in larger ones that would go over the edge', () => {
    const sized = (from: TextShape, size: number) => settle(withRoom(from, size, picture, measure), SIZES, picture, measure);
    const moved = moveBy(text, -770, 0) as TextShape;
    expect(linesOf(sized(moved, SMALL))).toEqual(lines);
    expect(linesOf(sized(moved, LARGE))).toEqual(lines);
    const large = sized(text, LARGE);
    expect(linesOf(large)).not.toEqual(lines);
    expect(bounds(large, measure).x + bounds(large, measure).width).toBeLessThanOrEqual(1200.001);
  });

  test('has as much room as there is where it was moved, if none of its lines was broken yet', () => {
    const short = moveBy(written({ x: 1100, y: 0 }, 'aaaa'), -1100, 0) as TextShape;
    const long = settle({ ...withRoom(short, MEDIUM, picture, measure), text: `${WORDS} ${WORDS}` }, SIZES, picture, measure);
    expect(linesOf(long)[0]).toHaveLength(99);
  });

  test('comes back into the picture when it is written on, also after a mouse has left it half outside', () => {
    const outside = moveBy(text, 0, -90) as TextShape;
    expect(bounds(outside, measure).y).toBe(-40);
    expect(settle({ ...withRoom(outside, MEDIUM, picture, measure), text: `${WORDS}.` }, SIZES, picture, measure).y).toBe(0);
  });
});

describe('drawn into the picture', () => {
  let draw: typeof import('../src/draw.ts');
  beforeAll(async () => {
    pageWithRoomFor(Infinity);
    draw = await import('../src/draw.ts');
  });
  afterAll(() => void vi.unstubAllGlobals());

  const drawnLines = async (text: TextShape) => {
    const { blob } = await draw.renderImage(photo, [text], picture, 'image/png');
    return open(blob).lines;
  };
  const photo = { ...picture, at: () => [255, 255, 255, 255] } as unknown as ImageBitmap;
  // Of the letters that are drawn here each is 10 pixels wide.
  const room = { width: 100, height: 400 };

  test('it has the lines that it was measured in, one under the other', async () => {
    const text = { ...placed({ x: 40, y: 20 }), text: 'aaaa bbbb cccc\ndd', room };
    expect(draw.measureText(text)).toMatchObject({ lines: ['aaaa bbbb', 'cccc', 'dd'], width: 90 });
    const lines = await drawnLines(text);
    expect(lines.map(({ text, x }) => [text, x])).toEqual([['aaaa bbbb', 40], ['cccc', 40], ['dd', 40]]);
    const step = fontSize(text) * 1.2;
    expect(lines.map(({ y }) => Math.round(y - lines[0]!.y))).toEqual([0, Math.round(step), Math.round(step * 2)]);
  });

  test('a line that is read from the right ends at the right side, and its signs stand on their side', async () => {
    const text = { ...placed({ x: 40, y: 20 }), text: 'سلام\naaaa bbbb', room };
    const [first, second] = await drawnLines(text);
    // An embedding, because `direction` of a canvas is new in Firefox. The marks of it are not seen, but counted here.
    expect(first!.text).toBe('\u202bسلام\u202c');
    expect(first!.x + 60).toBe(40 + 90);
    expect(second).toMatchObject({ text: 'aaaa bbbb', x: 40 });
  });
});
