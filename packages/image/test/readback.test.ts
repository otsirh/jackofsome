import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ReadBackError, readsBack } from '../src/readback.ts';
import { canEncode, encode, readPixels, toPngUrl } from '../src/scale.ts';

afterEach(() => void vi.unstubAllGlobals());

/** What a browser hands over for a value that was drawn. `at` is the place of the value: red, green, blue and how solid, a pixel after another. */
type Answer = (drawn: number, at: number) => number;

/** A page in a browser that answers like this. Returns what the page asked its canvases for. */
function pageIn(answer: Answer) {
  const asked: string[] = [];
  class Canvas {
    width = 0;
    height = 0;
    rows: number[][] = [];
    fillStyle = '';
    getContext = () => this;
    get canvas() {
      return this;
    }
    fillRect(_x: number, y: number) {
      this.rows[y] = [...this.fillStyle.match(/\d+/g)!.map(Number), 255];
    }
    getImageData(_x: number, _y: number, width: number, height: number) {
      asked.push('getImageData');
      const drawn = Array.from({ length: height }, (_, y) => Array.from({ length: width }, () => this.rows[y] ?? [0, 0, 0, 0])).flat(2);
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
  vi.stubGlobal('document', { createElement: () => new Canvas() });
  const canvas = Object.assign(new Canvas(), { width: 2, height: 1 });
  return { canvas: canvas as unknown as HTMLCanvasElement, context: canvas as unknown as CanvasRenderingContext2D, asked };
}

/** The same numbers from 0 up to `below` on every run. */
function dice(below: number): () => number {
  let seed = 1;
  return () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return (seed >> 16) % below;
  };
}

const faithful: Answer = (drawn) => drawn;
const isSolid = (at: number) => at % 4 === 3;

describe('a browser is believed when what comes back is what was drawn', () => {
  const noise = dice(4);
  const sides = dice(7);
  test.each<[string, Answer]>([
    ['to the last bit', faithful],
    ['but for the last bit, as in Brave', (drawn, at) => (isSolid(at) ? drawn : drawn ^ (noise() & 1))],
    ['but for the last two, as in Firefox', (drawn, at) => (isSolid(at) ? drawn : drawn ^ noise())],
    ['but for three steps either way, as in Safari', (drawn) => drawn + sides() - 3],
  ])('%s', (_, answer) => {
    pageIn(answer);
    for (let time = 0; time < 50; time++) expect(readsBack()).toBe(true);
  });
});

describe('and not when it is something else', () => {
  const noise = dice(256);
  test.each<[string, Answer]>([
    ['noise, as in Firefox and Tor Browser that resist fingerprinting', () => noise()],
    ['white', () => 255],
    ['nothing', () => 0],
    ['a shade of it', (drawn) => drawn + 4],
    ['one wrong value among the right ones', (drawn, at) => (at === 30 ? drawn - 10 : drawn)],
    ['an error', () => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    }],
  ])('%s', (_, answer) => {
    pageIn(answer);
    for (let time = 0; time < 50; time++) expect(readsBack()).toBe(false);
  });
});

test('nothing is read from a canvas in a browser that is not believed', async () => {
  const { canvas, context, asked } = pageIn(() => 255);
  await expect(encode(canvas, 'image/png')).rejects.toThrow(ReadBackError);
  expect(() => readPixels(context)).toThrow(ReadBackError);
  expect(() => toPngUrl(canvas)).toThrow(ReadBackError);
  // Only the check itself, once for each.
  expect(asked).toEqual(['getImageData', 'getImageData', 'getImageData']);
  // It does write the format, though, and a tool may offer it.
  expect(await canEncode('image/webp')).toBe(true);
});

test('once the person allows it, the next try goes through', async () => {
  let allowed = false;
  const { canvas, context } = pageIn((drawn) => (allowed ? drawn : 255));
  await expect(encode(canvas, 'image/jpeg')).rejects.toThrow(ReadBackError);
  allowed = true;
  expect((await encode(canvas, 'image/jpeg'))!.type).toBe('image/jpeg');
  expect(readPixels(context).data).toHaveLength(8);
  expect(toPngUrl(canvas)).toMatch(/^data:image\/png/);
});

/** Read any other way, a canvas gives a wrong picture in some browsers and says nothing. No one would see it in our own. */
test('no tool reads a canvas past the check', () => {
  const root = resolve(import.meta.dirname, '../../..');
  const reading = globSync('{apps,packages,tools}/*/src/**/*.{ts,tsx}', { cwd: root })
    .filter((file) => /\.(getImageData|toBlob|toDataURL|convertToBlob)\(/.test(readFileSync(resolve(root, file), 'utf8')));
  expect(reading.sort()).toEqual(['packages/image/src/readback.ts', 'packages/image/src/scale.ts']);
});
