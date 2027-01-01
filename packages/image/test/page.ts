import { vi } from 'vitest';

/** What a browser hands over for a value that was drawn. `at` is the place of the value: red, green, blue and how solid, a pixel after another. */
export type Answer = (drawn: number, at: number) => number;

/** A picture that is drawn. Most here have rows of one color each, or only a size, and some have every pixel. */
interface Picture {
  width: number;
  height: number;
  rows?: number[][];
  data?: Uint8Array;
}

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
    pictures: { picture: Picture; left: number; top: number }[] = [];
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
    /** Where a picture has nothing, what was there before stays. */
    drawImage(picture: Picture, left = 0, top = 0) {
      picture.rows?.forEach((color, row) => (this.rows[row] = color));
      if (picture.data) this.pictures.push({ picture, left, top });
    }
    getImageData(_x: number, top: number, width: number, height: number) {
      asked.push('getImageData');
      const drawn = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) this.rows[top + y]?.forEach((value, channel) => {
        for (let at = y * width * 4 + channel; at < (y + 1) * width * 4; at += 4) drawn[at] = value;
      });
      for (const { picture, left, top: down } of this.pictures) {
        for (let y = Math.max(0, down - top); y < Math.min(height, down - top + picture.height); y++) {
          const from = ((y + top - down) * picture.width - left) * 4;
          drawn.set(picture.data!.subarray(from, from + Math.min(width, picture.width + left) * 4), y * width * 4);
        }
      }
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
