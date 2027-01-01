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
    getContextAttributes = () => ({ alpha: true });
    get canvas() {
      return this;
    }
    fillRect(_x: number, y: number, _width: number, height: number) {
      const color = this.fillStyle === '#fff' ? [255, 255, 255, 255] : [...this.fillStyle.match(/\d+/g)!.map(Number), 255];
      if (this.width * this.height <= room) for (let row = y; row < y + height; row++) this.rows[row] = color;
    }
    clearRect(_x: number, y: number, _width: number, height: number) {
      for (let row = y; row < y + height; row++) delete this.rows[row];
    }
    /** Of most pictures here only the size counts. Where one has nothing, what was there before stays. */
    drawImage({ rows }: { rows?: number[][] }) {
      rows?.forEach((color, row) => (this.rows[row] = color));
    }
    getImageData(_x: number, top: number, width: number, height: number) {
      asked.push('getImageData');
      const drawn = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) this.rows[top + y]?.forEach((value, channel) => {
        for (let at = y * width * 4 + channel; at < (y + 1) * width * 4; at += 4) drawn[at] = value;
      });
      return { data: drawn.map(answer) };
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
