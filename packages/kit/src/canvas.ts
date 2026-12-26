/**
 * Gives the memory of a canvas back at once. A browser counts it until it gets
 * round to collecting the canvas, and Safari allows little in all: past that,
 * the next canvas cannot be drawn on. A page of a PDF or a photo takes tens of megabytes.
 */
export function freeCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = canvas.height = 0;
}

/** Puts a canvas in its holder, or nothing, in place of what is there. At no moment is there neither the old one nor the new one. */
export function showCanvas(holder: HTMLElement, canvas: HTMLCanvasElement | null): void {
  const old = holder.querySelectorAll('canvas');
  holder.replaceChildren(...(canvas ? [canvas] : []));
  old.forEach(freeCanvas);
}

/**
 * For text on a canvas that nobody sees. While `work` draws or measures it, the canvas is in the page, and the text gets
 * the letters that it has on the screen. Those depend on the language: 直 is written one way in Japan and another way in
 * China, and in Firefox even Arabic gets another font. A canvas has its language from the page, and outside of it none.
 */
export function inPage<T>(canvas: HTMLCanvasElement, work: () => T): T {
  canvas.hidden = true;
  // On an Arabic page, a text would otherwise end where it is told to begin.
  canvas.dir = 'ltr';
  document.body.append(canvas);
  try {
    return work();
  } finally {
    canvas.remove();
    canvas.hidden = false;
  }
}
