import { CanvasLimitError, drawCanvas, encode, isSeeThrough, lightPng, safeSize, type OutputType, type Size } from '@jackofsome/image';
import { freeCanvas, inPage, isFromRight, LINE_HEIGHT, rememberBlocks } from '@jackofsome/kit';
import { drawCover, drawPicture, lookAt } from './cover.ts';
import { arrowHead, inLines, stepRadius, type ArrowShape, type MeasureText, type Rect, type Shape, type TextShape } from './shapes.ts';

/** One drawing routine for the screen and for the saved image, so that they do not differ. */
export const FONT = '"Golos Text Variable", system-ui, sans-serif';
const fontOf = (size: number) => `600 ${size}px ${FONT}`;

const measuring = document.createElement('canvas').getContext('2d')!;
let known = rememberBlocks();
/** For when a font has arrived. In its letters a text is wider or narrower than before. */
export const measureAgain = () => void (known = rememberBlocks());

export const measureText: MeasureText = (text) => {
  const { size, room } = text;
  return known([document.documentElement.lang, size, room?.width, room?.height, text.text].join(' '), () =>
    inPage(measuring.canvas, () => inLines(text, (line, size) => {
      measuring.font = fontOf(size);
      return measuring.measureText(line).width;
    })));
};

/**
 * Draws the part of the image in `view`, with the marks on it, over the whole canvas. If the canvas is the smaller one,
 * the image is made smaller: at low quality for the screen, where it is drawn again at every step of a drag, and at high
 * quality for the finished image.
 */
export function drawScene(context: CanvasRenderingContext2D, image: ImageBitmap, shapes: Shape[], view: Rect, quality: 'low' | 'high' = 'low'): void {
  const { covers, dark } = lookAt(image, shapes, view);
  drawPicture(context, image, [...covers.values()], view, quality);
  for (const shape of shapes) {
    const cover = covers.get(shape);
    if (cover) drawCover(context, cover, view, quality);
    else drawMark(context, shape, view, dark.has(shape));
  }
}

/** Draws one mark over what is there. A hidden part is not among them: it needs to know what is around it. */
export function drawMark(context: CanvasRenderingContext2D, shape: Shape, view: Rect, onDark = false): void {
  context.save();
  // The shapes are in pixels of the original, so they keep their places on the photo at any size.
  context.scale(context.canvas.width / view.width, context.canvas.height / view.height);
  context.translate(-view.x, -view.y);
  drawShape(context, shape, onDark);
  context.restore();
}

function drawShape(context: CanvasRenderingContext2D, shape: Shape, onDark: boolean): void {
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
    case 'marker':
      // Multiplying keeps dark text crisp on light images, but would vanish on dark ones.
      context.globalCompositeOperation = onDark ? 'source-over' : 'multiply';
      context.globalAlpha = onDark ? 0.35 : 0.75;
      return context.fillRect(shape.x, shape.y, shape.width, shape.height);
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
  const { lines, size, width } = measureText(shape);
  context.font = fontOf(size);
  // Firefox tells how far the letters reach up and down only since version 116. In ours they reach this far, and without a
  // number nothing at all would be drawn.
  const { fontBoundingBoxAscent: up = 0.98 * size, fontBoundingBoxDescent: down = 0.22 * size } = context.measureText('x');
  // The same baseline as a line of HTML text, so nothing moves when typing ends.
  const baseline = (size * LINE_HEIGHT - up - down) / 2 + up;
  context.lineWidth = size * 0.16;
  context.strokeStyle = contrast(shape.color);
  const drawn = lines.map((line, index) => {
    const fromRight = isFromRight(line);
    // These marks put a line in order from the right. Firefox can be told to do that itself only since version 126.
    const text = fromRight ? `\u202b${line}\u202c` : line;
    const x = shape.x + (fromRight ? width - context.measureText(text).width : 0);
    return { text, x, y: shape.y + baseline + index * size * LINE_HEIGHT };
  });
  // An outline keeps it readable on any background. All of them come first: that of a line would cover the signs under the
  // letters of the one above it.
  for (const { text, x, y } of drawn) context.strokeText(text, x, y);
  for (const { text, x, y } of drawn) context.fillText(text, x, y);
}

/** White or near-black, whichever reads better next to a #rrggbb colour. */
export function contrast(color: string): string {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16)) as [number, number, number];
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#14181b' : '#ffffff';
}

/**
 * A PNG that weighs so many times as much as a JPEG is too heavy. Of letters and drawings the browsers make it at most
 * 2.3 times as heavy, and of a photo 3 to 11 times.
 */
const HEAVY = 3;

/**
 * The finished image: at full resolution, or if the browser has no room for that, `capped` at a size that every
 * browser has room for. Drawn from scratch, so it carries no camera or location data.
 * Without a `type`, it is a PNG unless that is many times heavier than a JPEG, as it is of a photo, and also than the
 * `fileSize` bytes that the image came in. A photo that has lost nothing so far takes about as many, and stays whole.
 * A JPEG has no transparency. If anything in the finished image is see-through, it is a PNG instead, as its `blob` says.
 * For the clipboard it is always a PNG, and one that is soon made: there every browser unpacks it, and packs it anew.
 * Rejects with `CanvasLimitError` if there is no room even for the smaller one.
 */
export async function renderImage(
  image: ImageBitmap, shapes: Shape[], view: Rect, type: OutputType | 'clipboard' | null, fileSize = 0,
): Promise<{ blob: Blob; capped: boolean }> {
  const render = async (size: Size): Promise<Blob> => {
    const canvas = drawCanvas(size, (context) => inPage(context.canvas, () => drawScene(context, image, shapes, view, 'high')));
    try {
      const context = canvas.getContext('2d')!;
      if (type === 'clipboard') return written(await encode(canvas, 'image/png'));
      const wanted = type ?? 'image/jpeg';
      const format = wanted === 'image/jpeg' && isSeeThrough(context) ? 'image/png' : wanted;
      if (format === 'image/jpeg') {
        // What is all but solid would still come out darker, because in place of nothing a JPEG has black.
        context.globalCompositeOperation = 'destination-over';
        context.fillStyle = 'rgb(255 255 255)';
        context.fillRect(0, 0, size.width, size.height);
      }
      if (format === 'image/png') return written(await lightPng(canvas));
      const jpeg = written(await encode(canvas, format, 0.92));
      if (type) return jpeg;
      const own = (fileSize * view.width * view.height) / (image.width * image.height);
      const png = await encode(canvas, 'image/png');
      return (png && png.size < HEAVY * Math.max(jpeg.size, own) && (await lightPng(canvas))) || jpeg;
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

function written(file: Blob | null): Blob {
  if (!file) throw new CanvasLimitError('The browser cannot write a picture this large');
  return file;
}
