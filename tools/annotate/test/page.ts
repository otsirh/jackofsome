import { vi } from 'vitest';
import type { Rect } from '../src/shapes.ts';

/** Red, green, blue and how solid, each up to 255. */
export type Color = readonly [number, number, number, number];

/** Anything with a colour at every pixel, such as a photo. */
export interface Picture {
  width: number;
  height: number;
  at(x: number, y: number): Color;
}

/** A line of text on a picture, where it begins, and the language whose letters it is written in: '' if the canvas had none. */
interface Line {
  text: string;
  x: number;
  y: number;
  lang: string;
}

type Four = [number, number, number, number];

const NOTHING: Color = [0, 0, 0, 0];
const files = new WeakMap<Blob, Picture & { lines: Line[] }>();

/** The picture in a file that was made on one of these pages. */
export const open = (file: Blob) => files.get(file)!;

/** How much of the pixel at x, y lies in this area. */
const share = (area: Rect, x: number, y: number) =>
  Math.max(0, Math.min(x + 1, area.x + area.width) - Math.max(x, area.x)) *
  Math.max(0, Math.min(y + 1, area.y + area.height) - Math.max(y, area.y));

/** Colours mixed by weight, and in whole numbers, as a canvas keeps them. A see-through one counts for less. */
function mix(parts: (readonly [Color, weight: number])[]): Color {
  const sum: Four = [0, 0, 0, 0];
  let weights = 0;
  for (const [[red, green, blue, solid], weight] of parts) {
    weights += weight;
    sum[0] += red * solid * weight;
    sum[1] += green * solid * weight;
    sum[2] += blue * solid * weight;
    sum[3] += solid * weight;
  }
  const solid = Math.round(sum[3] / weights);
  return solid ? [Math.round(sum[0] / sum[3]), Math.round(sum[1] / sum[3]), Math.round(sum[2] / sum[3]), solid] : NOTHING;
}

/** One colour on top of another, which shows as far as the first one lets it through. */
const lay = ([red, green, blue, solid]: Color, below: Color) => mix([[[red, green, blue, 255], solid / 255], [below, 1 - solid / 255]]);

/**
 * A page in a browser with room for this many pixels on a canvas. A larger one takes drawing without a word and
 * stays empty, and a file is written of it all the same.
 *
 * Its canvases know the colour of every pixel, and work it out only when asked, so they can be as large as a photo.
 * At full size a picture is drawn as it is. Made smaller, a pixel is mixed from all that are up to two smaller pixels
 * away, which is more than in any real browser. As the standard has it, that takes in pixels next to the part that is
 * being drawn, too. At low quality it is mixed from the four nearest ones only, but not below half the size: there
 * a browser with a graphics card takes them from a copy that it has already made smaller.
 *
 * A text has no pixels here, only the language whose letters it gets: that of the page, and none on a canvas that is not
 * in it. Returns the page, whose language may be changed, and also how many bytes a picture takes as a file of each type.
 * With zero of them it cannot be written.
 */
export function pageWithRoomFor(room: number) {
  const page: { lang: string; weights: Record<string, number> } = { lang: 'en', weights: {} };
  const inPage = new Set<Canvas>();
  class Canvas implements Picture {
    lines: Line[] = [];
    size = { width: 0, height: 0 };
    /** What each drawing makes of the colour that is already there. */
    layers: ((x: number, y: number, below: Color) => Color)[] = [];
    fillStyle = 'rgb(0 0 0)';
    globalAlpha = 1;
    globalCompositeOperation = 'source-over';
    imageSmoothingQuality = 'low';
    /** Where drawings land: moved by x and y, and this many times as wide and as high. */
    move = { x: 0, y: 0, across: 1, down: 1 };
    path: Rect | null = null;
    clipped: Rect | null = null;
    kept: Partial<Canvas>[] = [];

    getContext = () => this;
    get canvas() {
      return this;
    }
    get width() {
      return this.size.width;
    }
    get height() {
      return this.size.height;
    }
    set width(width: number) {
      this.size = { ...this.size, width };
      this.layers = [];
    }
    set height(height: number) {
      this.size = { ...this.size, height };
      this.layers = [];
    }
    at(x: number, y: number): Color {
      return this.layers.reduce((below, layer) => layer(x, y, below), NOTHING);
    }
    /** What is on it now, whatever is drawn later. */
    copy() {
      const { layers, lines, size } = this;
      const known = new Map<number, Color>();
      return {
        ...size,
        lines,
        at(x: number, y: number): Color {
          const place = y * size.width + x;
          let color = known.get(place);
          if (!color) known.set(place, (color = layers.reduce((below, layer) => layer(x, y, below), NOTHING)));
          return color;
        },
      };
    }

    save() {
      const { fillStyle, globalAlpha, globalCompositeOperation, imageSmoothingQuality, move, clipped } = this;
      this.kept.push({ fillStyle, globalAlpha, globalCompositeOperation, imageSmoothingQuality, move, clipped });
    }
    restore() {
      Object.assign(this, this.kept.pop());
    }
    scale(across: number, down: number) {
      this.move = { ...this.move, across: this.move.across * across, down: this.move.down * down };
    }
    translate(x: number, y: number) {
      const { x: left, y: top } = this.area(x, y, 0, 0);
      this.move = { ...this.move, x: left, y: top };
    }
    /** Where on the canvas this area is. */
    area(...[x, y, width, height]: Four): Rect {
      const { move } = this;
      return { x: move.x + x * move.across, y: move.y + y * move.down, width: width * move.across, height: height * move.down };
    }
    beginPath() {}
    rect(...area: Four) {
      this.path = this.area(...area);
    }
    clip() {
      this.clipped = this.path;
    }

    draw(area: Rect, change: (below: Color, part: number, x: number, y: number) => Color) {
      const { clipped } = this;
      if (this.width * this.height > room) return;
      this.layers = [...this.layers, (x, y, below) => {
        const part = share(area, x, y) * (clipped ? share(clipped, x, y) : 1);
        return part ? change(below, part, x, y) : below;
      }];
    }
    paint(area: Rect, colorAt: (x: number, y: number) => Color) {
      const { globalAlpha, globalCompositeOperation } = this;
      this.draw(area, (below, part, x, y) => {
        const [red, green, blue, solid] = colorAt(x, y);
        const on = (value: number, under: number) => (globalCompositeOperation === 'multiply' ? value * (1 - (below[3] / 255) * (1 - under / 255)) : value);
        const drawn: Color = [on(red, below[0]), on(green, below[1]), on(blue, below[2]), solid * globalAlpha * part];
        return globalCompositeOperation === 'destination-over' ? lay(below, drawn) : lay(drawn, below);
      });
    }
    fillRect(...area: Four) {
      const [red, green, blue] = this.fillStyle.match(/\d+/g)!.map(Number) as Four;
      this.paint(this.area(...area), () => [red, green, blue, 255]);
    }
    clearRect(...area: Four) {
      this.draw(this.area(...area), (below, part) => mix([[below, 1 - part], [NOTHING, part]]));
    }
    /** As in a browser: which part of the picture, if not all of it, then where to, and how large, if not as it is. */
    drawImage(source: Picture, ...numbers: number[]) {
      const image = source instanceof Canvas ? source.copy() : source;
      const { width, height } = image;
      const [fromX, fromY, fromWidth, fromHeight] = (numbers.length === 8 ? numbers.splice(0, 4) : [0, 0, width, height]) as Four;
      const [x, y, toWidth = width, toHeight = height] = numbers as Four;
      const to = this.area(x, y, toWidth, toHeight);
      // So many pixels of the picture make one here.
      const [across, down] = [fromWidth / to.width, fromHeight / to.height];
      const reach = (step: number) => (this.imageSmoothingQuality === 'low' && step < 2 ? 1 : 2.5 * step);
      const [wide, high] = [reach(across), reach(down)];
      /** Which pixels of a row or a column are mixed into the one with its middle here, and with what weight: the further off, the less. */
      const mixed = (middle: number, reach: number, size: number): [at: number, weight: number][] => {
        const first = Math.floor(middle - reach);
        return Array.from({ length: Math.ceil(middle + reach) - first }, (_, at) => first + at)
          .map((at): [number, number] => [Math.min(size - 1, Math.max(0, at)), reach - Math.abs(at + 0.5 - middle)])
          .filter(([, weight]) => weight > 0);
      };
      this.paint(to, (toX, toY) => {
        if (across === 1 && down === 1) return image.at(fromX + toX - to.x, fromY + toY - to.y);
        const columns = mixed(fromX + (toX + 0.5 - to.x) * across, wide, width);
        const rows = mixed(fromY + (toY + 0.5 - to.y) * down, high, height);
        return mix(columns.flatMap(([column, one]) => rows.map(([row, two]) => [image.at(column, row), one * two] as const)));
      });
    }

    strokeText() {}
    fillText(text: string, x: number, y: number) {
      this.lines = [...this.lines, { text, x, y, lang: this.spoken }];
    }
    /** Letters are ten pixels wide, and nine in Korean. On a Mac they are narrower in it, too. */
    measureText(text: string) {
      return { width: text.length * (this.spoken === 'ko' ? 9 : 10), fontBoundingBoxAscent: 20, fontBoundingBoxDescent: 5 };
    }
    get spoken() {
      return inPage.has(this) ? page.lang : '';
    }
    remove() {
      inPage.delete(this);
    }

    /** Of an area as large as a photo it hands over only one pixel in so many. To work out all of them would take minutes. */
    getImageData(left: number, top: number, width: number, height: number) {
      const step = Math.ceil((width * height) / 2 ** 14);
      const [across, down] = [Math.ceil(width / step), Math.ceil(height / step)];
      const pixels = Array.from({ length: across * down }, (_, at) => this.at(left + (at % across) * step, top + Math.floor(at / across) * step));
      return { data: Uint8ClampedArray.from(pixels.flat()) };
    }
    toBlob(done: (file: Blob | null) => void, type: string) {
      const { [type]: weight = 1 } = page.weights;
      const file = new Blob([new Uint8Array(weight)], { type });
      files.set(file, this.copy());
      done(weight ? file : null);
    }
  }
  /** Any other element takes no room. The breaker of lines looks at some, to learn how the browser breaks them. */
  const box = () => ({ style: {}, getBoundingClientRect: () => ({ height: 0 }), remove: () => {} });
  vi.stubGlobal('document', {
    documentElement: page,
    createElement: (name: string) => (name === 'canvas' ? new Canvas() : box()),
    body: { append: (element: unknown) => element instanceof Canvas && inPage.add(element) },
  });
  return page;
}
