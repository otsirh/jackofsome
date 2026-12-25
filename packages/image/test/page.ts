import { vi } from 'vitest';

/** What a browser hands over for a value that was drawn. `at` is the place of the value: red, green, blue and how solid, a pixel after another. */
export type Answer = (drawn: number, at: number) => number;

/**
 * A page in a browser that answers like this and has room for this many pixels on a canvas. A larger
 * one takes drawing without a word and stays empty. Returns what the page asked its canvases for.
 */
export function pageIn(answer: Answer, room = Infinity) {
  const asked: string[] = [];
  class Canvas {
    width = 0;
    height = 0;
    rows: number[][] = [];
    fillStyle = 'rgb(0 0 0)';
    getContext = () => this;
    get canvas() {
      return this;
    }
    fillRect(_x: number, y: number) {
      if (this.width * this.height <= room) this.rows[y] = [...this.fillStyle.match(/\d+/g)!.map(Number), 255];
    }
    clearRect(_x: number, y: number) {
      delete this.rows[y];
    }
    drawImage() {}
    getImageData(_x: number, top: number, width: number, height: number) {
      asked.push('getImageData');
      const drawn = Array.from({ length: height }, (_, y) => Array.from({ length: width }, () => this.rows[top + y] ?? [0, 0, 0, 0])).flat(2);
      return { data: Uint8ClampedArray.from(drawn, answer) };
    }
    toBlob(done: (blob: Blob) => void, type: string) {
      asked.push('toBlob');
      done(new Blob(['picture'], { type }));
    }
    toDataURL() {
      asked.push('toDataURL');
      return 'data:image/png;base64,';
    }
  }
  vi.stubGlobal('HTMLCanvasElement', Canvas);
  vi.stubGlobal('document', { createElement: () => new Canvas() });
  const canvas = Object.assign(new Canvas(), { width: 2, height: 1 });
  return { canvas: canvas as unknown as HTMLCanvasElement, context: canvas as unknown as CanvasRenderingContext2D, asked };
}
