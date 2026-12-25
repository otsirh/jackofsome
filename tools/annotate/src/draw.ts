import { CanvasLimitError, drawCanvas, encode, ReadBackError, readPixels, safeSize, type OutputType, type Size } from '@jackofsome/image';
import { freeCanvas } from '@jackofsome/kit';
import { arrowHead, fontSize, LINE_HEIGHT, stepRadius, type ArrowShape, type Rect, type Shape, type TextShape } from './shapes.ts';

/** One drawing routine for the screen and for the saved image, so they cannot differ. */
export const FONT = '"Golos Text Variable", system-ui, sans-serif';
export const fontOf = (size: number) => `600 ${size}px ${FONT}`;

const measuring = document.createElement('canvas').getContext('2d')!;
export function measureText(line: string, size: number): number {
  measuring.font = fontOf(size);
  return measuring.measureText(line).width;
}

/** Draws the part of the image in `view`; the context's origin is the corner of that part. */
export function drawScene(context: CanvasRenderingContext2D, image: ImageBitmap, shapes: Shape[], view: Rect): void {
  context.save();
  context.beginPath();
  context.rect(0, 0, view.width, view.height);
  context.clip();
  context.translate(-view.x, -view.y);
  context.drawImage(image, 0, 0);
  for (const shape of shapes) {
    context.save();
    drawShape(context, image, shape);
    context.restore();
  }
  context.restore();
}

function drawShape(context: CanvasRenderingContext2D, image: ImageBitmap, shape: Shape): void {
  context.strokeStyle = context.fillStyle = shape.color;
  context.lineWidth = shape.size;
  context.lineCap = context.lineJoin = 'round';
  switch (shape.kind) {
    case 'arrow':
      return drawArrow(context, shape);
    case 'box':
      context.beginPath();
      context.roundRect(shape.x, shape.y, shape.width, shape.height, Math.min(shape.size * 1.5, shape.width / 2, shape.height / 2));
      return context.stroke();
    case 'ellipse':
      context.beginPath();
      context.ellipse(shape.x + shape.width / 2, shape.y + shape.height / 2, shape.width / 2, shape.height / 2, 0, 0, Math.PI * 2);
      return context.stroke();
    case 'marker': {
      // Multiplying keeps dark text crisp on light images, but would vanish on dark ones.
      const [r, g, b] = averageColor(image, shape);
      const dark = r * 0.299 + g * 0.587 + b * 0.114 < 110;
      context.globalCompositeOperation = dark ? 'source-over' : 'multiply';
      context.globalAlpha = dark ? 0.35 : 0.75;
      return context.fillRect(shape.x, shape.y, shape.width, shape.height);
    }
    case 'hide': {
      // One flat colour, not a blur or a mosaic: from those, text can be recovered.
      const [r, g, b] = averageColor(image, shape);
      context.fillStyle = `rgb(${r} ${g} ${b})`;
      return context.fillRect(shape.x, shape.y, shape.width, shape.height);
    }
    case 'pen':
      context.beginPath();
      shape.points.forEach((point, index) => {
        const next = shape.points[index + 1];
        if (index === 0) context.moveTo(point.x, point.y);
        if (next) context.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
        else context.lineTo(point.x, point.y);
      });
      return context.stroke();
    case 'text':
      return drawText(context, shape);
    case 'step': {
      const radius = stepRadius(shape);
      context.beginPath();
      context.arc(shape.x, shape.y, radius, 0, Math.PI * 2);
      context.fill();
      context.lineWidth = Math.max(1, shape.size * 0.4);
      context.strokeStyle = context.fillStyle = contrast(shape.color);
      context.stroke();
      context.font = fontOf(radius * (shape.number > 99 ? 0.85 : 1.2));
      context.textAlign = 'center';
      const label = String(shape.number);
      const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = context.measureText(label);
      return context.fillText(label, shape.x, shape.y + (up - down) / 2);
    }
  }
}

function drawArrow(context: CanvasRenderingContext2D, shape: ArrowShape): void {
  const { from, to } = shape;
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const head = Math.min(arrowHead(shape), length);
  context.translate(to.x, to.y);
  context.rotate(Math.atan2(to.y - from.y, to.x - from.x));
  context.beginPath();
  context.moveTo(-length, 0);
  context.lineTo(-head * 0.8, 0); // Stops inside the head, so the tip stays sharp.
  context.stroke();
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(-head, -head * 0.55);
  context.lineTo(-head * 0.75, 0);
  context.lineTo(-head, head * 0.55);
  context.closePath();
  context.fill();
}

function drawText(context: CanvasRenderingContext2D, shape: TextShape): void {
  const size = fontSize(shape);
  context.font = fontOf(size);
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = context.measureText('x');
  // The same baseline as a line of HTML text, so nothing moves when typing ends.
  const baseline = (size * LINE_HEIGHT - up - down) / 2 + up;
  context.lineWidth = size * 0.16;
  context.strokeStyle = contrast(shape.color);
  shape.text.split('\n').forEach((line, index) => {
    const y = shape.y + baseline + index * size * LINE_HEIGHT;
    context.strokeText(line, shape.x, y); // An outline keeps it readable on any background.
    context.fillText(line, shape.x, y);
  });
}

/** White or near-black, whichever reads better next to a #rrggbb colour. */
export function contrast(color: string): string {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16)) as [number, number, number];
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#14181b' : '#ffffff';
}

const SAMPLE = 8;
let sampling: CanvasRenderingContext2D | null = null;

function averageColor(image: ImageBitmap, area: Rect): [number, number, number] {
  if (!sampling) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SAMPLE;
    sampling = canvas.getContext('2d', { willReadFrequently: true })!;
    sampling.imageSmoothingQuality = 'high';
  }
  sampling.clearRect(0, 0, SAMPLE, SAMPLE);
  sampling.drawImage(image, area.x, area.y, Math.max(1, area.width), Math.max(1, area.height), 0, 0, SAMPLE, SAMPLE);
  let data;
  try {
    data = readPixels(sampling).data;
  } catch (error) {
    // Seen on the screen only: while the browser refuses this, no finished image is made.
    if (error instanceof ReadBackError) return [128, 128, 128];
    throw error;
  }
  const total = [0, 0, 0];
  let weight = 0;
  for (let index = 0; index < data.length; index += 4) {
    const alpha = data[index + 3]!;
    for (let channel = 0; channel < 3; channel++) total[channel]! += data[index + channel]! * alpha;
    weight += alpha;
  }
  return total.map((sum) => (weight ? Math.round(sum / weight) : 128)) as [number, number, number];
}

/**
 * The finished image: at full resolution, or if the browser has no room for that, `capped` at a size that every
 * browser has room for. Drawn from scratch, so it carries no camera or location data.
 * Rejects with `CanvasLimitError` if there is no room even for the smaller one.
 */
export async function renderImage(image: ImageBitmap, shapes: Shape[], view: Rect, type: OutputType): Promise<{ blob: Blob; capped: boolean }> {
  const render = async (size: Size): Promise<Blob> => {
    const canvas = drawCanvas(size, (context) => {
      // Everything is in pixels of the original, so the shapes keep their places on the photo at any size.
      context.scale(size.width / view.width, size.height / view.height);
      context.imageSmoothingQuality = 'high';
      drawScene(context, image, shapes, view);
    });
    try {
      const blob = await encode(canvas, type, 0.92);
      if (!blob) throw new CanvasLimitError('The browser cannot write a picture this large');
      return blob;
    } finally {
      // As large as the photo itself, and made again for every copy and download.
      freeCanvas(canvas);
    }
  };
  try {
    return { blob: await render(view), capped: false };
  } catch (error) {
    const safe = safeSize(view);
    if (!(error instanceof CanvasLimitError) || safe.width * safe.height >= view.width * view.height) throw error;
    return { blob: await render(safe), capped: true };
  }
}
