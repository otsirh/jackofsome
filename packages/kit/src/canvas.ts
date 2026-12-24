/**
 * Gives the memory of a canvas back at once. A browser counts it until it gets
 * round to collecting the canvas, and Safari allows little in all: past that,
 * the next canvas cannot be drawn on. A page of a PDF or a photo takes tens of megabytes.
 */
export function freeCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = canvas.height = 0;
}
