import { drawCanvas, ReadBackError, readPixels } from '@jackofsome/image';
import { freeCanvas } from '@jackofsome/kit';
import { clipTo, wholePixels, type Point, type Rect, type Shape } from './shapes.ts';

type Color = [red: number, green: number, blue: number, solid: number];

/**
 * What goes over a hidden part of the image: every pixel that the part touches, in one flat colour. Not a blur or a
 * mosaic: from those, text can be recovered.
 *
 * Nothing that comes out may depend on what is under a cover. Whoever knows how it is written could try everything it
 * may say until the result is the same: of the ten thousand PINs of four digits, the average colour alone leaves a few
 * hundred, and sometimes two. So a cover takes its colour from around it, where everyone can see it anyway.
 */
export interface Cover extends Rect {
  color: Color;
}

const CLEAR: Color = [0, 0, 0, 0];
const cssOf = ([red, green, blue]: Color) => `rgb(${red} ${green} ${blue})`;
const sameSize = (one: Rect, other: Rect) => one.width === other.width && one.height === other.height;
const overlap = (one: Rect, other: Rect) => clipTo(one, other).width > 0 && clipTo(one, other).height > 0;
const holds = (area: Rect, { x, y }: Point) => x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height;

/** What the marks take from the image: the cover of each hidden part, and the markers that lie on something dark. */
export function lookAt(image: ImageBitmap, shapes: Shape[], view: Rect): { covers: Map<Shape, Cover>; dark: Set<Shape> } {
  const boxes = new Map<Shape, Rect>();
  const under = new Map<Shape, Point[]>();
  for (const shape of shapes) {
    if (shape.kind === 'hide') boxes.set(shape, clipTo(wholePixels(shape), view));
    if (shape.kind === 'marker') under.set(shape, spread(clipTo(shape, view)));
  }
  const hidden = [...boxes.values()];
  /** Whether this pixel can still be seen in the end. No other one is looked at. */
  const isSeen = (pixel: Point) => holds(view, pixel) && !hidden.some((box) => holds(box, pixel));
  const around = new Map<Shape, Point[]>();
  for (const [shape, box] of boxes) around.set(shape, pixelsAround(box, hidden, view));
  // All at once, because every time a browser hands out colours, it first has to finish what it is drawing.
  const colors = colorsAt(image, [...around.values(), ...under.values()].flat().filter(isSeen));

  const covers = new Map<Shape, Cover>();
  for (const [shape, box] of boxes) covers.set(shape, { ...box, color: middle(around.get(shape)!.map((pixel) => colors.get(pixel) ?? CLEAR)) });
  const onTop = [...covers.values()].reverse();
  const dark = new Set<Shape>();
  for (const [marker, pixels] of under) {
    if (isDark(pixels.map((pixel) => colors.get(pixel) ?? onTop.find((cover) => holds(cover, pixel))?.color ?? CLEAR))) dark.add(marker);
  }
  return { covers, dark };
}

/** Pixels all over an area, in eight rows of eight. */
const spread = ({ x, y, width, height }: Rect): Point[] =>
  Array.from({ length: 64 }, (_, at) => ({
    x: Math.floor(x + ((at % 8) + 0.5) * (width / 8)),
    y: Math.floor(y + (Math.floor(at / 8) + 0.5) * (height / 8)),
  }));

/**
 * Pixels around a box that can be seen: in `view`, and under none of the boxes. The nearest ones, so that a box in a row
 * or on a button gets the colour of those, but spread out and so many that neither a few letters decide what most of them
 * look like nor a line right at the side of the box, such as the frame of a field. The more of what is there is hidden,
 * the further it looks, or the lines between the cells of a table would decide once the cells are covered.
 */
function pixelsAround(box: Rect, boxes: Rect[], view: Rect): Point[] {
  const seen: Point[] = [];
  let covered = 0;
  const side = Math.min(box.width, box.height);
  const furthest = Math.max(view.width, view.height);
  for (let round = 0, away = 0; seen.length < 64 + covered / 2 && away <= furthest; round++, away += Math.max(0.5, (side + away) / 64)) {
    const [left, right] = [Math.floor(box.x - away) - 1, Math.ceil(box.x + box.width + away)];
    const [top, bottom] = [Math.floor(box.y - away) - 1, Math.ceil(box.y + box.height + away)];
    // Every time somewhere else along the sides, and evenly spread however many rounds it takes.
    const along = (round * 0.618) % 1;
    const x = Math.round(left + (right - left) * along);
    const y = Math.round(top + (bottom - top) * along);
    for (const pixel of [{ x, y: top }, { x, y: bottom }, { x: left, y }, { x: right, y }]) {
      if (boxes.some((other) => holds(other, pixel))) covered++;
      else if (holds(view, pixel)) seen.push(pixel);
    }
  }
  return seen;
}

/**
 * Kept from one drawing to the next, for the sake of Chrome: it lets the graphics card draw a new canvas, and takes long
 * to read it, until it finds that this one is read every time. Not told so in advance, for the sake of Safari, which
 * then needs milliseconds for every single pixel that is copied.
 */
let reading: CanvasRenderingContext2D | null = null;

/**
 * The colours of these pixels of the image, or none if the browser does not hand them out. Every pixel is copied by
 * itself and at its full size, because where a browser makes a part of an image smaller, it mixes in what is next to it.
 */
function colorsAt(image: ImageBitmap, pixels: Point[]): Map<Point, Color> {
  if (!pixels.length) return new Map();
  reading ??= document.createElement('canvas').getContext('2d')!;
  reading.canvas.width = 64;
  reading.canvas.height = Math.ceil(pixels.length / 64);
  for (const [at, { x, y }] of pixels.entries()) reading.drawImage(image, x, y, 1, 1, at % 64, Math.floor(at / 64), 1, 1);
  try {
    const { data } = readPixels(reading);
    return new Map(pixels.map((pixel, at) => [pixel, [...data.slice(at * 4, at * 4 + 4)] as Color]));
  } catch (error) {
    // Seen on the screen only: while the browser refuses this, no finished image is made.
    if (error instanceof ReadBackError) return new Map();
    throw error;
  }
}

/** The middle one of the colours, channel by channel: on a page with writing, that is the page. Grey if none is solid. */
function middle(colors: Color[]): Color {
  const solid = colors.filter((color) => color[3] > 127);
  const of = (channel: 0 | 1 | 2) => solid.map((color) => color[channel]).sort((a, b) => a - b)[solid.length >> 1] ?? 128;
  return [of(0), of(1), of(2), 255];
}

function isDark(colors: Color[]): boolean {
  let light = 0;
  let weight = 0;
  for (const [red, green, blue, solid] of colors) {
    light += (red * 0.299 + green * 0.587 + blue * 0.114) * solid;
    weight += solid;
  }
  return light < 110 * weight;
}

/**
 * Lays a cover over what was drawn before it: in the finished image, over every pixel that it touches. Filled in part,
 * one would still show some of a mark that is under it. On the screen the edges stay where they are, so that a thin
 * strip left open between two covers shows there too, and not only in the finished image.
 */
export function drawCover(context: CanvasRenderingContext2D, cover: Cover, view: Rect, quality: 'low' | 'high'): void {
  const across = context.canvas.width / view.width;
  const down = context.canvas.height / view.height;
  const place = { x: (cover.x - view.x) * across, y: (cover.y - view.y) * down, width: cover.width * across, height: cover.height * down };
  const { x, y, width, height } = quality === 'high' ? wholePixels(place) : place;
  context.fillStyle = cssOf(cover.color);
  context.fillRect(x, y, width, height);
}

/** So long a side of the image is copied at once. Every browser has room for a canvas like that. */
const PIECE = 1024;
/** So far around a pixel of the smaller picture a browser may look for what to mix into it. The furthest that any did was two pixels. */
const REACH = 8;

/**
 * Draws the part of the image in `view` over the whole canvas, which is of the same size or smaller. In a smaller
 * picture several pixels are mixed into one, and what is hidden or cropped away would tint what lies next to it. So
 * the image is copied at its full size, cut and covered, and only then made smaller: piece by piece, because it comes
 * to this when there is no room for all of it. For the screen that would take too long at every step of a drag, and
 * only the pieces are made like this that have something hidden near them.
 */
export function drawPicture(context: CanvasRenderingContext2D, image: ImageBitmap, covers: Cover[], view: Rect, quality: 'low' | 'high'): void {
  const { width, height } = context.canvas;
  const across = width / view.width;
  const down = height / view.height;
  const whole = { x: 0, y: 0, width: image.width, height: image.height };
  const allSeen = (area: Rect) => sameSize(clipTo(area, view), area) && !covers.some((cover) => overlap(cover, area));

  context.imageSmoothingQuality = quality;
  const atOnce = allSeen(whole) || (across === 1 && down === 1);
  if (atOnce || quality === 'low') context.drawImage(image, view.x, view.y, view.width, view.height, 0, 0, width, height);
  if (atOnce) return;

  // Browsers make a picture smaller by halves. As every piece starts at a multiple of eight, they do it alike in all of them.
  const margin = Math.ceil(REACH / Math.min(across, down) / 8) * 8;
  for (let y = 0; y < view.height; y += PIECE) {
    for (let x = 0; x < view.width; x += PIECE) {
      const around = clipTo({ x: view.x + x - margin, y: view.y + y - margin, width: PIECE + 2 * margin, height: PIECE + 2 * margin }, whole);
      if (quality === 'low' && allSeen(around)) continue;
      const part = clipTo(around, view);
      let copy;
      if (quality === 'high') {
        copy = drawCanvas(part, (pen) => drawCovered(pen, image, covers, part));
      } else {
        // Without asking whether there is room for it: the answer takes long, and a no would take the whole tool down.
        copy = document.createElement('canvas');
        copy.width = part.width;
        copy.height = part.height;
        drawCovered(copy.getContext('2d')!, image, covers, part);
      }
      const left = Math.round(x * across);
      const top = Math.round(y * down);
      context.save();
      context.beginPath();
      context.rect(left, top, Math.round((x + PIECE) * across) - left, Math.round((y + PIECE) * down) - top);
      context.clip();
      context.clearRect(0, 0, width, height);
      context.drawImage(copy, (part.x - view.x) * across, (part.y - view.y) * down, part.width * across, part.height * down);
      context.restore();
      // Safari puts drawing off until it has to, and a copy that is gone by then comes out less sharp than the others.
      // To hand a pixel back, it has to.
      copy.getContext('2d')!.drawImage(context.canvas, 0, 0, 1, 1, 0, 0, 1, 1);
      freeCanvas(copy);
    }
  }
}

/** Draws this part of the image at its full size, with the covers on it. */
function drawCovered(context: CanvasRenderingContext2D, image: ImageBitmap, covers: Cover[], part: Rect): void {
  context.drawImage(image, -part.x, -part.y);
  for (const cover of covers) {
    context.fillStyle = cssOf(cover.color);
    context.fillRect(cover.x - part.x, cover.y - part.y, cover.width, cover.height);
  }
}
