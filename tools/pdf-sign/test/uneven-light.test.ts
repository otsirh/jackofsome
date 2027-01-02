import { describe, expect, test } from 'vitest';
import { paperToTransparent } from '../src/signature/image.ts';

type Color = [red: number, green: number, blue: number];
/** What is seen at a place of the photo, in pixels from its top left corner. */
type At<T> = (x: number, y: number) => T;

const [WIDTH, HEIGHT] = [600, 400];
const PAPER: Color = [236, 233, 226];
const BLUE: Color = [32, 52, 140];
const BLACK: Color = [22, 22, 26];
const PENCIL: Color = [118, 118, 122];

/** A pen that went up and down in the middle of the sheet. */
const pen = (thickness: number): At<boolean> => (x, y) => x >= 150 && x < 450 && Math.abs(y - 200 - 50 * Math.sin(x / 22)) < thickness;
/** A name in a thin frame, with some room around it. */
const stamp: At<boolean> = (x, y) => pen(6)(x, y) || (x >= 80 && x < 520 && y >= 90 && y < 310 && !(x >= 83 && x < 517 && y >= 93 && y < 307));
/** From 0 to 1 on the way from one place to the other. */
const between = (from: number, to: number, at: number) => Math.min(1, Math.max(0, (at - from) / (to - from)));

interface Scene {
  paper?: Color;
  ink?: Color;
  isInk?: At<boolean>;
  /** How much of the light of the lamp gets there. */
  light?: At<number>;
  /** What lies there beside the sheet, if anything does. */
  table?: At<Color | null>;
}

/** In a photo, nothing is quite even. */
function photo({ paper = PAPER, ink = BLUE, isInk = pen(6), light = () => 1, table = () => null }: Scene): ImageData {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0, at = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++, at += 4) {
      const color = table(x, y) ?? (isInk(x, y) ? ink : paper);
      const off = ((x * 7 + y * 13) % 9) - 4;
      data.set([...color.map((channel) => channel * light(x, y) + off), 255], at);
    }
  }
  return { data, width: WIDTH, height: HEIGHT } as ImageData;
}

/** How much of the ink is gone, and how much is left of all that is none, in pixels. At the very edge of a stroke either is right. */
function compare({ data }: ImageData, isInk: At<boolean>) {
  let [gone, left] = [0, 0];
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const alpha = data[(y * WIDTH + x) * 4 + 3]!;
      const around = [isInk(x - 2, y), isInk(x + 2, y), isInk(x, y - 2), isInk(x, y + 2), isInk(x, y)];
      if (around.every(Boolean) && alpha < 128) gone++;
      if (!around.some(Boolean) && alpha >= 24) left++;
    }
  }
  return { gone, left };
}

/** It lies over the lower right corner, and over the end of the signature. */
const shadow: At<number> = (x, y) => 1 - 0.5 * between(600, 640, x + y);
/** The shadow of a hand in the sun. It comes in from below, and has a sharp edge. */
const hand: At<number> = (x, y) => 1 - 0.5 * between(-4, 4, 130 * (1 - Math.hypot((x - 330) / 130, (HEIGHT - y) / 190)));
/** That of a phone, with its round corners. */
const phone: At<number> = (x, y) => 1 - 0.5 * between(-2, 2, 16 - Math.hypot(Math.max(0, 216 - x, x - 414), Math.max(0, 246 - y)));
/** Those of two fingers, which come in from the right. */
const fingers: At<number> = (x, y) => ([150, 225].some((middle) => Math.hypot(Math.min(0, x - 430), y - middle) < 26) ? 0.5 : 1);
/** What is left where a hand keeps the light of the window away: that of the lamp, which is warmer. */
const inWarmShadow: At<Color | null> = (x, y) => (hand(x, y) > 0.9 ? null : ((pen(6)(x, y) ? BLUE : PAPER).map((channel, at) => channel * [0.66, 0.57, 0.42][at]!) as Color));

/** How deep it is in a thumb that comes in from the right, and ends at 420. Less than 0 is beside it. */
const inThumb: At<number> = (x, y) => 42 - Math.hypot(Math.min(0, x - 462), y - 190 - 0.12 * (x - 462));
/** It is darker towards its edge, has a nail, and throws a shadow on what is close to it. */
const thumb = (skin: Color, under: At<Color | null> = () => null): At<Color> => (x, y) => {
  const inside = inThumb(x, y);
  const isNail = Math.hypot(x - 455, (y - 189) * 1.2) < 21;
  if (inside < 0) return (under(x, y) ?? (pen(6)(x, y) ? BLUE : PAPER)).map((channel) => channel * (1 - 0.45 * Math.exp(inside / 7))) as Color;
  return skin.map((channel) => (isNail ? channel + 0.2 * (230 - channel) : channel) * (0.62 + 0.38 * between(0, 30, inside))) as Color;
};
/** A stroke that leaves the photo on the right. */
const runsOut: At<boolean> = (x, y) => pen(6)(x, y) || (x >= 300 && Math.abs(y - 90 - 20 * Math.sin(x / 60)) < 24);
/** A sheet that lies aslant. Less than 0 is beside it. */
const onSheet: At<number> = (x, y) => Math.min(x - 50 - 0.1 * y, 560 - x - 0.1 * y, y - 30 - 0.05 * x, 385 - y - 0.05 * x);
const wood: At<Color> = (x, y) => {
  const grain = 1 + 0.25 * Math.sin(y / 4 + 3 * Math.sin(x / 90));
  return [150 * grain, 104 * grain, 66 * grain];
};

describe('only the ink is left of a photo', () => {
  test.each<[string, Scene]>([
    ['with a shadow across a part of it', { light: shadow }],
    ['with a shadow in the middle', { light: (x, y) => 0.58 + 0.42 * between(50, 130, Math.hypot(x - 300, y - 200)) }],
    ['with the shadow of a hand, which has a sharp edge in the sun', { light: hand }],
    ['with the shadow of a phone in the sun', { light: phone }],
    ['with the shadows of fingers in the sun', { light: fingers }],
    ['with a hand that keeps the light of the window away, but not that of the lamp', { table: inWarmShadow }],
    ['that is darker towards its corners', { light: (x, y) => 1 - 1.1 * ((x / WIDTH - 0.5) ** 2 + (y / HEIGHT - 0.5) ** 2) }],
    ['of a pencil under a lamp at one side', { ink: PENCIL, light: (x) => 1 - 0.0011 * x }],
    ['of a sheet on a wooden table, half in a shadow', { table: (x, y) => (onSheet(x, y) < 0 ? wood(x, y) : null), light: shadow }],
    ['of a sheet on a light table, with a thin shadow along its edge', {
      table: (x, y) => (onSheet(x, y) >= 0 ? null : onSheet(x, y) < -4 ? [206, 196, 184] : [110, 106, 100]),
    }],
    ['with a dark table along its lower edge', { table: (x, y) => (y > 370 + 0.02 * x ? [52, 50, 54] : null) }],
    ['of a thick pen that fills much of it', { ink: BLACK, isInk: pen(45) }],
    ['of a thick red pen', { ink: [200, 40, 40], isInk: pen(45) }],
    ['of a brush with a light ink, which is as dark as a shadow', { ink: [92, 128, 205], isInk: pen(80) }],
    ['of a brush whose strokes run out of it side by side', { isInk: (x, y) => y > 120 && x > 100 && x < 500 && x % 100 < 85 }],
    ...([['red', [200, 40, 40]], ['green', [30, 120, 70]], ['light blue', [92, 128, 205]], ['brown', [120, 76, 50]], ['gray', [118, 118, 122]], ['black', BLACK]] as const)
      .map(([name, ink]): [string, Scene] => [`of a thick ${name} pen that runs out of it`, { ink: [...ink], isInk: runsOut }]),
    ['of a signature that reaches to its side', { isInk: (x, y) => x >= 300 && Math.abs(y - 200 - 50 * Math.sin(x / 22)) < 6 }],
    ['of a stamp, which has a frame', { isInk: stamp }],
    ['of a stamp under a lamp at one side', { isInk: stamp, light: (x) => 1 - 0.0011 * x }],
    ['of a red stamp that is cut off at its side', { ink: [200, 40, 40], isInk: (x, y) => stamp(x - 150, y) }],
    // Where a color has no blue at all, there is nothing to measure its warmth by.
    ['of a yellow note with a shadow on it', { paper: [255, 222, -20], ink: BLACK, light: shadow }],
    ['of a yellow note on a white table', { paper: [255, 222, -20], table: (x, y) => (y < 60 || x < 80 ? [250, 250, 250] : null) }],
  ])('%s', (_, scene) => {
    const image = photo(scene);
    paperToTransparent(image);
    expect(compare(image, scene.isInk ?? pen(6))).toEqual({ gone: 0, left: 0 });
  });
});

describe('a thumb that holds the sheet is not left', () => {
  const OLIVE: Color = [198, 150, 112];
  test.each<[string, Scene]>([
    ['with very light skin', { table: thumb([240, 205, 185]) }],
    ['with light skin', { table: thumb([228, 180, 150]) }],
    ['with olive skin', { table: thumb(OLIVE) }],
    ['with brown skin', { table: thumb([141, 92, 62]) }],
    ['with dark skin', { table: thumb([96, 63, 48]) }],
    ['with very dark skin', { table: thumb([56, 44, 38]) }],
    ['under a lamp at one side', { table: thumb(OLIVE), light: (x) => 1 - 0.0011 * x }],
    ['and the signature stays, when the sheet lies on a wooden table', { table: thumb(OLIVE, (x, y) => (onSheet(x, y) < 0 ? wood(x, y) : null)) }],
  ])('%s', (_, scene) => {
    const image = photo(scene);
    paperToTransparent(image);
    // Right beside the thumb, a stroke may end a little earlier.
    expect(compare(image, (x, y) => pen(6)(x, y) && inThumb(x, y) < -16).gone).toBe(0);
    expect(compare(image, (x, y) => pen(6)(x, y) && inThumb(x, y) < 0).left).toBe(0);
  });
});

test('a gray sheet on a brighter table is no blot, though it is dark and has a sharp edge', () => {
  const image = photo({
    paper: [196, 194, 190], table: (x, y) => (onSheet(x, y) < 0 ? [250, 250, 250] : null), light: (x, y) => 1 - 0.4 * between(800, 850, x + y),
  });
  paperToTransparent(image);
  const { gone, left } = compare(image, pen(6));
  expect(gone).toBe(0);
  // At the corners of the sheet, a trace of it can stay.
  expect(left).toBeLessThan((WIDTH * HEIGHT) / 200);
});

test('ink in a shadow gets the color that it has in the light', () => {
  const image = photo({ light: shadow });
  paperToTransparent(image);
  const colorAt = (x: number): Color => {
    const y = Math.round(200 + 50 * Math.sin(x / 22));
    return [...image.data.slice((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3)] as Color;
  };
  for (const x of [180, 260, 440, 446]) {
    for (const [channel, value] of colorAt(x).entries()) expect(Math.abs(value - BLUE[channel]!), `At ${x}`).toBeLessThan(16);
  }
});
