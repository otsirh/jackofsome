import { aboutDrawing, drawCanvas, fitWithin, openImage, readPixels, toPngUrl, type Lacks } from '@jackofsome/image';
import { freeCanvas, inPage } from '@jackofsome/kit';
import { brightness, clearSurroundings, isDarkAtSide, isLitEvenly, mostCommon, paperLight, VISIBLE } from './paper.ts';

/** A signature as a tightly cropped, transparent PNG. */
export interface Signature {
  src: string;
  width: number;
  height: number;
}

export type Stroke = { x: number; y: number }[];

const OUTPUT_SCALE = 4;

export function paintStrokes(context: CanvasRenderingContext2D, strokes: Stroke[], color: string): void {
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = 2.6;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (const stroke of strokes) {
    const first = stroke[0];
    const last = stroke.at(-1);
    if (!first || !last) continue;
    context.beginPath();
    if (isDot(stroke)) {
      context.arc(first.x, first.y, 1.6, 0, Math.PI * 2);
      context.fill();
      continue;
    }
    // Curves through the midpoints turn sampled points into a smooth line.
    context.moveTo(first.x, first.y);
    for (let index = 1; index < stroke.length - 1; index++) {
      const point = stroke[index]!;
      const next = stroke[index + 1]!;
      context.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
    }
    context.lineTo(last.x, last.y);
    context.stroke();
  }
}

/** What strokes take up, together with the ink around their points: half the thickness of the pen, and its soft edge. */
export function boundsOf(strokes: Stroke[]) {
  const ink = 2;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  // Not Math.max(...points): a long scribble has more of them than a call takes arguments.
  for (const { x, y } of strokes.flat()) {
    left = Math.min(left, x - ink);
    top = Math.min(top, y - ink);
    right = Math.max(right, x + ink);
    bottom = Math.max(bottom, y + ink);
  }
  return { left, top, right, bottom };
}

/** Whether a stroke is a dot and no line. Even a hand that means to hold still moves by a pixel or two during a click. */
export const isDot = (stroke: Stroke): boolean => stroke.every(({ x, y }) => Math.hypot(x - stroke[0]!.x, y - stroke[0]!.y) < 4);

/**
 * Null if there are only dots. Those come from a slip of the hand, or from trying out the pad. As a signature is always made
 * as large as its place on the page, a dot would become a blot there, and be remembered instead of the real signature.
 */
export function signatureFromStrokes(strokes: Stroke[], color: string): Signature | null {
  if (strokes.every(isDot)) return null;
  // Not from the corner of the pad on: what was added on a pad of another size can lie to the left of it, or above it.
  const { left, top, right, bottom } = boundsOf(strokes);
  const size = { width: Math.ceil((right - left) * OUTPUT_SCALE), height: Math.ceil((bottom - top) * OUTPUT_SCALE) };
  return crop(drawCanvas(size, (context) => {
    context.scale(OUTPUT_SCALE, OUTPUT_SCALE);
    context.translate(-left, -top);
    paintStrokes(context, strokes, color);
  }));
}

/** The font must already be loaded. Null if nothing of the text can be seen: some characters only join others, or keep them apart. */
export function signatureFromText(text: string, font: string, color: string): Signature | null {
  const size = 160;
  // Generous margins: script letters reach outside their boxes. The crop removes the excess.
  return crop(drawCanvas({ width: 4000, height: size * 3 }, (context) => {
    const { canvas } = context;
    // The letters that the font does not have are then the same as on the button.
    inPage(canvas, () => {
      context.font = `${size}px "${font}"`;
      context.fillStyle = color;
      context.textBaseline = 'middle';
      context.fillText(text, size, canvas.height / 2, canvas.width - size * 2);
    });
  }));
}

export interface Photo {
  /**
   * No more of them than a signature needs. They are kept for as long as the person is at it, and a phone has no room for all
   * the fifty million that its camera may give.
   */
  pixels: ImageData;
  /** What is not in it as it was meant, if it is a drawing (SVG). */
  lacks?: Lacks;
}

/** Throws if the browser cannot decode the file as an image. A HEIC photo may have to wait for its decoder, until it is given up. */
export async function openPhoto(file: File, givenUp: AbortSignal): Promise<Photo> {
  const bitmap = await openImage(file, givenUp);
  try {
    const canvas = drawCanvas(fitWithin(bitmap, 1400), (context) => context.drawImage(bitmap, 0, 0, context.canvas.width, context.canvas.height));
    const pixels = readPixels(canvas.getContext('2d')!);
    freeCanvas(canvas);
    return { pixels, lacks: aboutDrawing(bitmap)?.lacks };
  } finally {
    bitmap.close();
  }
}

/** The signature in a photo, or why there is none: no ink on the paper, or nothing to see in the whole picture. The photo stays as it is. */
export function signatureFromPhoto(photo: ImageData, removeBackground: boolean): Signature | 'noInk' | 'blankPhoto' {
  if (drawnPart(photo).count === 0) return 'blankPhoto';
  const image = new ImageData(photo.data.slice(), photo.width);
  if (removeBackground) paperToTransparent(image);
  return crop(drawCanvas(image, (context) => context.putImageData(image, 0, 0))) ?? 'noInk';
}

/** Takes the paper away from around the ink, if there is any. Of a sheet without ink nothing is left, not even the dust on it. */
export function paperToTransparent(image: ImageData): void {
  const { data } = image;
  const shades = new Uint32Array(256);
  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3]! > 0) shades[Math.round(brightness(data, index))]!++;
  }
  const level = mostCommon(shades);
  if (isInkAlone(image, level)) return;

  // How bright each pixel is beside the paper around it, in hundredths. What a photo of a signature has most of is paper, in
  // the light and in a shadow. In even light all of them can be compared as they are, if there is nothing but the sheet.
  const isEven = isLitEvenly(image);
  const uneven = isEven && !isDarkAtSide(image, level) ? null : paperLight(image, isEven ? level : null);
  const light = uneven ?? new Float32Array(data.length / 4).fill(100);
  const shares = new Float32Array(data.length / 4);
  const common = new Uint32Array(200);
  for (let pixel = 0; pixel < light.length; pixel++) {
    if (light[pixel] === 0) data[pixel * 4 + 3] = 0;
    if (data[pixel * 4 + 3] === 0) continue;
    shares[pixel] = (brightness(data, pixel * 4) / light[pixel]!) * 100;
    common[Math.min(199, Math.round(shares[pixel]!))]!++;
  }
  const paper = uneven ? mostCommon(common, 5) : level;
  // Fully clear just below the paper's brightness, fully solid at half of it.
  const clear = paper * 0.82;
  const solid = paper * 0.5;
  for (let pixel = 0; pixel < shares.length; pixel++) {
    data[pixel * 4 + 3]! *= Math.min(1, Math.max(0, (clear - shares[pixel]!) / Math.max(1, clear - solid)));
  }
  if (uneven) clearSurroundings(image, light);

  let ink = 0;
  let best = 0;
  for (let pixel = 0; pixel < light.length; pixel++) {
    if (data[pixel * 4 + 3]! < VISIBLE) continue;
    ink++;
    best = Math.max(best, light[pixel]!);
  }
  // A few specks are no signature, and would be blown up to the size of one. The ink of a small one, on a photo of a whole
  // sheet, is still several times as much.
  if (ink < (image.width * image.height) / 10_000) return void data.fill(0);
  // In a shadow the ink is darker too. All of it gets the color that it has where there is the most light.
  for (let pixel = 0; pixel < light.length; pixel++) {
    if (data[pixel * 4 + 3] === 0) continue;
    for (let channel = pixel * 4; channel < pixel * 4 + 3; channel++) data[channel] = data[channel]! * (best / light[pixel]!);
  }
}

/**
 * Whether there is only ink in the picture, and no paper: other programs save a signature like that, and an iPhone can lift
 * one out of a photo. What there is most of is then the ink itself, and it would be taken away. Paper is light. The ink of
 * a pen may be too, but its strokes fill little of the place that they take up. A sheet that was cut out together with
 * them fills most of it, and still about half if it lies aslant.
 */
function isInkAlone(image: ImageData, mostCommon: number): boolean {
  const { width, height, count } = drawnPart(image);
  // With nothing missing around it, it is a photo, and has paper however dark it is.
  if (count === image.width * image.height) return false;
  // Where it looks like strokes, a lighter shade can be ink too.
  return mostCommon < (count < 0.45 * width * height ? 150 : 100);
}

/** The smallest box around everything that can be seen, and how many pixels in it can. */
function drawnPart({ data, width, height }: ImageData) {
  let left = width, top = height, right = -1, bottom = -1, count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! < VISIBLE) continue;
      count++;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  return { left, top, width: right - left + 1, height: bottom - top + 1, count };
}

/** What can be seen on a canvas, with nothing around it, or null if nothing can. The canvas is not needed after that. */
function crop(canvas: HTMLCanvasElement): Signature | null {
  try {
    const { left, top, width, height, count } = drawnPart(readPixels(canvas.getContext('2d')!));
    if (count === 0) return null;
    const result = drawCanvas({ width, height }, (context) => context.drawImage(canvas, -left, -top));
    const src = toPngUrl(result);
    freeCanvas(result);
    return { src, width, height };
  } finally {
    freeCanvas(canvas);
  }
}
