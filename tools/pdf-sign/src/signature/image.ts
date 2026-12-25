import { openImage, readPixels, toPngUrl } from '@jackofsome/image';
import { inPage } from '@jackofsome/kit';

/** A signature as a tightly cropped, transparent PNG. */
export interface Signature {
  src: string;
  width: number;
  height: number;
}

export type Stroke = { x: number; y: number }[];

const OUTPUT_SCALE = 4;

function createCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  return { canvas, context: canvas.getContext('2d', { willReadFrequently: true })! };
}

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
    if (stroke.length < 3) {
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

export function signatureFromStrokes(strokes: Stroke[], color: string): Signature | null {
  const points = strokes.flat();
  if (points.length === 0) return null;
  // Not Math.max(...points): a long scribble has more of them than a call takes arguments.
  let width = 0;
  let height = 0;
  for (const point of points) {
    width = Math.max(width, point.x);
    height = Math.max(height, point.y);
  }
  const { canvas, context } = createCanvas((width + 4) * OUTPUT_SCALE, (height + 4) * OUTPUT_SCALE);
  context.scale(OUTPUT_SCALE, OUTPUT_SCALE);
  paintStrokes(context, strokes, color);
  return crop(canvas, context);
}

/** The font must already be loaded. */
export function signatureFromText(text: string, font: string, color: string): Signature | null {
  if (text.trim() === '') return null;
  const size = 160;
  const { canvas, context } = createCanvas(1, 1);
  // The letters that the font does not have are then the same as on the button.
  inPage(canvas, () => {
    context.font = `${size}px "${font}"`;
    // Generous margins: script letters reach outside their boxes. The crop removes the excess.
    canvas.width = Math.min(4000, Math.ceil(context.measureText(text).width + size * 2));
    canvas.height = size * 3;
    context.font = `${size}px "${font}"`;
    context.fillStyle = color;
    context.textBaseline = 'middle';
    context.fillText(text, size, canvas.height / 2, canvas.width - size * 2);
  });
  return crop(canvas, context);
}

/** Throws if the browser cannot decode the file as an image. */
export async function signatureFromPhoto(file: File, removeBackground: boolean): Promise<Signature | null> {
  const bitmap = await openImage(file);
  const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const { canvas, context } = createCanvas(bitmap.width * scale, bitmap.height * scale);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  if (removeBackground) paperToTransparent(context);
  return crop(canvas, context);
}

function paperToTransparent(context: CanvasRenderingContext2D): void {
  const image = readPixels(context);
  const { data } = image;
  const brightness = (index: number) => data[index]! * 0.299 + data[index + 1]! * 0.587 + data[index + 2]! * 0.114;

  // Paper is the most common brightness in a photo of a signature.
  const histogram = new Uint32Array(256);
  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3]! > 0) histogram[Math.round(brightness(index))]!++;
  }
  const paper = histogram.indexOf(Math.max(...histogram));

  // Fully clear just below the paper's brightness, fully solid at half of it.
  const clear = paper * 0.82;
  const solid = paper * 0.5;
  for (let index = 0; index < data.length; index += 4) {
    const opacity = Math.min(1, Math.max(0, (clear - brightness(index)) / Math.max(1, clear - solid)));
    data[index + 3] = data[index + 3]! * opacity;
  }
  context.putImageData(image, 0, 0);
}

function crop(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D): Signature | null {
  const { width, height } = canvas;
  const { data } = readPixels(context);
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! < 24) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return null;
  const result = createCanvas(right - left + 1, bottom - top + 1);
  result.context.drawImage(canvas, -left, -top);
  return { src: toPngUrl(result.canvas), width: result.canvas.width, height: result.canvas.height };
}
