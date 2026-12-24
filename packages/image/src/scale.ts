export interface Size {
  width: number;
  height: number;
}

/** The same proportions with the longer side at most `longest`. Never larger than the original. */
export function fitWithin({ width, height }: Size, longest: number): Size {
  const scale = Math.min(1, longest / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * The image drawn at this size, over `background` if the result must not be see-through.
 * A browser shrinks by looking only at the pixels nearest to each new one, which turns fine
 * detail into noise. Halving counts every pixel, so a large reduction goes by halves first.
 */
export function drawScaled(image: ImageBitmap, size: Size, background?: string): HTMLCanvasElement {
  let source: ImageBitmap | HTMLCanvasElement = image;
  while (source.width / 2 >= size.width && source.height / 2 >= size.height) {
    const half = draw(source, { width: Math.ceil(source.width / 2), height: Math.ceil(source.height / 2) });
    if (source instanceof HTMLCanvasElement) releaseCanvas(source);
    source = half;
  }
  const result = draw(source, size, background);
  if (source instanceof HTMLCanvasElement) releaseCanvas(source);
  return result;
}

function draw(source: ImageBitmap | HTMLCanvasElement, { width, height }: Size, background?: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

/** Gives the memory back now. Safari on a phone otherwise runs out of it after a few large canvases. */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = canvas.height = 0;
}

export type OutputType = 'image/jpeg' | 'image/png' | 'image/webp';

/** Null when the browser cannot do it: the canvas is larger than it allows, or it does not write this format. */
export function encode(canvas: HTMLCanvasElement, type: OutputType, quality?: number): Promise<Blob | null> {
  // Asked for a format it does not write, a browser quietly writes PNG.
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob?.type === type ? blob : null), type, quality));
}

const writable = new Map<OutputType, Promise<boolean>>();

/** Whether this browser writes the format. Safari, for one, shows WebP but does not write it. */
export function canEncode(type: OutputType): Promise<boolean> {
  let answer = writable.get(type);
  if (!answer) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    writable.set(type, (answer = encode(canvas, type).then(Boolean)));
  }
  return answer;
}
