import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { OutputType } from '../src/scale.ts';
import { pageIn, type Answer } from './page.ts';

// Both sides as they are, the page and what runs in its worker. Around them stands a browser made of a few lines, in which
// anything can go wrong.

/** The colour of every row of a picture. */
type Rows = number[][];

/** A picture on its way to the worker. What is not in memory is lost when the graphics card breaks down. */
class Bitmap {
  isHeld = true;
  constructor(public rows: Rows, readonly width: number, readonly height: number, readonly isInMemory: boolean) {
    bitmaps.push(this);
  }
  close() {
    this.isHeld = false;
  }
}

/** A canvas off the page. The page copies a picture with it, and the worker makes a file of it. */
class OffscreenCanvas {
  rows: Rows = [];
  private isInMemory = false;
  constructor(public width: number, public height: number) {
    (new.target === OffscreenCanvas ? onPage : inWorker).push(this);
  }
  getContext(_kind: string, settings?: CanvasRenderingContext2DSettings) {
    this.isInMemory = Boolean(settings?.willReadFrequently);
    return {
      drawImage: ({ rows }: { rows: Rows }) => void (this.rows = hasRoom ? rows : []),
      getImageData: () => ({ data: this.rows.flat() }),
      transferFromImageBitmap: (bitmap: Bitmap | null) => void (this.rows = bitmap?.rows ?? []),
    };
  }
  transferToImageBitmap = () => new Bitmap(this.rows, this.width, this.height, this.isInMemory);
  convertToBlob = ({ type }: { type: OutputType }) => makeFile(this.rows, type);
}
class CanvasInWorker extends OffscreenCanvas {}

class StandInWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  ended = false;
  private readonly inside = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage: (data: unknown) => setImmediate(() => this.onmessage?.({ data })),
  };
  private readonly runs: Promise<unknown>;

  constructor(script: Blob) {
    workers.push(this);
    this.runs = Promise.all([script.text(), begin(this)]).then(([text]) => new Function('self', 'OffscreenCanvas', text)(this.inside, CanvasInWorker));
  }
  postMessage({ bitmap: own, ...order }: { bitmap: Bitmap }) {
    const bitmap = { ...own, rows: own.isInMemory || !breaksDown ? own.rows : [] };
    // It is not on the page any more.
    own.close();
    void this.runs.then(() => setImmediate(() => this.inside.onmessage!({ data: { ...order, bitmap } })));
  }
  terminate() {
    this.ended = true;
  }
}

let workers: StandInWorker[];
let onPage: OffscreenCanvas[];
let inWorker: OffscreenCanvas[];
let bitmaps: Bitmap[];
/** What a worker waits for before it runs. */
let begin: (worker: StandInWorker) => unknown;
/** How it writes a file. */
let makeFile: (rows: Rows, type: OutputType) => Promise<Blob>;
/** Whether the page has the memory for a copy. Without it, a canvas takes drawing without a word and stays empty. */
let hasRoom: boolean;
/** Whether the graphics card breaks down as soon as a picture has been handed over. */
let breaksDown: boolean;
let encode: (canvas: HTMLCanvasElement, type: OutputType, quality?: number) => Promise<Blob | null>;
let ReadBackError: new () => Error;

const fileOf = (rows: Rows, type: string) => new Blob([JSON.stringify(rows)], { type });

beforeEach(async () => {
  [workers, onPage, inWorker, bitmaps, hasRoom, breaksDown] = [[], [], [], [], true, false];
  begin = () => {};
  makeFile = async (rows, type) => fileOf(rows, type);
  vi.stubGlobal('navigator', { userAgentData: {} });
  vi.stubGlobal('Worker', StandInWorker);
  vi.stubGlobal('OffscreenCanvas', OffscreenCanvas);
  vi.stubGlobal('createImageBitmap', async (file: Blob) => ({ rows: JSON.parse(await file.text()), close() {} }));
  vi.spyOn(URL, 'createObjectURL').mockImplementation((script) => script as unknown as string);
  // The page keeps its worker.
  vi.resetModules();
  ({ encode } = await import('../src/scale.ts'));
  ({ ReadBackError } = await import('../src/readback.ts'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A canvas with a row of this colour on it, and what the page asks its canvases for. */
function drawing(color = [40, 90, 160, 255], answer: Answer = (drawn) => drawn) {
  const { canvas, asked } = pageIn(answer);
  return { canvas: Object.assign(canvas, { rows: [color] }), asked };
}

/** Who has written this file. */
const writerOf = async (file: Promise<Blob | null>) => ((await (await file)!.text()) === 'picture' ? 'page' : 'worker');

test('only Chromium has a worker write, and only what the page would have to wait for', async () => {
  const { canvas } = drawing();
  const writers = async () => Promise.all((['image/png', 'image/jpeg', 'image/webp'] as const).map(async (type) => [type, await writerOf(encode(canvas, type, 0.8))]));
  expect(await writers()).toEqual([['image/png', 'worker'], ['image/jpeg', 'worker'], ['image/webp', 'page']]);
  vi.stubGlobal('navigator', {});
  expect(await writers()).toEqual([['image/png', 'page'], ['image/jpeg', 'page'], ['image/webp', 'page']]);
});

test('many pictures at once are written by one worker, and each gets its own file', async () => {
  const colors = Array.from({ length: 20 }, (_, index) => [index, 0, 0, 255]);
  // The first ones take the longest.
  makeFile = async (rows, type) => {
    for (let turn = rows[0]![0]!; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
    return fileOf(rows, type);
  };
  const files = await Promise.all(colors.map((color) => encode(drawing(color).canvas, 'image/png')));
  expect(await Promise.all(files.map(async (file) => JSON.parse(await file!.text())))).toEqual(colors.map((color) => [color]));
  expect(workers).toHaveLength(1);
});

test('noise that nobody sees does not matter, as in Brave', async () => {
  makeFile = async (rows, type) => fileOf(rows.map((color) => color.map((value, at) => (at === 3 ? value : value ^ 1))), type);
  expect(await writerOf(encode(drawing().canvas, 'image/png'))).toBe('worker');
});

test('a file that the browser had no room for comes by way of an address instead, if the canvas can be written at all', async () => {
  // It says how large it is, and nothing can be read from it (`blobs.ts` in the kit).
  makeFile = async (rows, type) => Object.assign(fileOf(rows, type), { slice: () => ({ arrayBuffer: () => Promise.reject(new DOMException('', 'NotReadableError')) }) });
  const { canvas } = drawing();
  const address = vi.fn((type: string) => `data:${type};base64,${btoa('the same bytes')}`);
  const file = await encode(Object.assign(canvas, { toDataURL: address }), 'image/jpeg', 0.8);
  expect([file!.type, await file!.text()]).toEqual(['image/jpeg', 'the same bytes']);
  expect(address).toHaveBeenCalledExactlyOnceWith('image/jpeg', 0.8);
  // What a canvas says that is too large, or in a browser that does not know the kind of file.
  for (const nothing of ['data:,', `data:image/png;base64,${btoa('another kind')}`]) {
    address.mockReturnValue(nothing);
    await expect(encode(canvas, 'image/jpeg', 0.8)).resolves.toBeNull();
  }
});

const refuse = (name: string) => () => {
  throw new DOMException('No', name);
};
const never = () => new Promise(() => {});

test.each<[string, () => void]>([
  ['there are no workers', () => vi.stubGlobal('Worker', undefined)],
  ['none may be started', () => vi.stubGlobal('Worker', class { constructor() { refuse('SecurityError')(); } })],
  ['its script does not run', () => (begin = (worker) => (setImmediate(() => worker.onerror!(new Event('error'))), never()))],
  ['it writes other pixels than the ones drawn', () => (makeFile = async (rows, type) => fileOf(rows.map((color) => color.map((value) => value ^ 64)), type))],
  ['it writes an empty picture', () => (makeFile = async (_, type) => fileOf([], type))],
  ['it cannot write', () => (makeFile = async () => refuse('EncodingError')())],
  ['it does not write this format', () => (makeFile = async (rows) => fileOf(rows, 'image/png'))],
  ['a copy cannot be handed over', () => vi.spyOn(StandInWorker.prototype, 'postMessage').mockImplementation(refuse('DataCloneError'))],
])('the page writes the picture if %s', async (_, spoil) => {
  spoil();
  const { canvas } = drawing();
  for (let time = 0; time < 2; time++) {
    const file = (await encode(canvas, 'image/jpeg'))!;
    expect([await file.text(), file.type]).toEqual(['picture', 'image/jpeg']);
  }
  expect(workers.length).toBeLessThanOrEqual(1);
  expect(bitmaps.filter(({ isHeld }) => isHeld)).toEqual([]);
});

test('without the memory for a copy the page writes the picture, and the worker the next one', async () => {
  const { canvas } = drawing();
  await encode(canvas, 'image/png');
  hasRoom = false;
  expect(await writerOf(encode(canvas, 'image/png'))).toBe('page');
  expect(bitmaps.filter(({ isHeld }) => isHeld)).toEqual([]);
  hasRoom = true;
  expect(await writerOf(encode(canvas, 'image/png'))).toBe('worker');
});

test('what has been handed over outlives the graphics card', async () => {
  const { canvas } = drawing([1, 2, 3, 255]);
  await encode(canvas, 'image/png');
  breaksDown = true;
  expect(await (await encode(canvas, 'image/png'))!.text()).toBe('[[1,2,3,255]]');
});

test('a worker that never answers is waited for once, and not for long', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  begin = never;
  const { canvas, asked } = drawing();
  const first = writerOf(encode(canvas, 'image/png'));
  await vi.advanceTimersByTimeAsync(1999);
  expect(asked).not.toContain('toBlob');
  await vi.advanceTimersByTimeAsync(1);
  expect(await first).toBe('page');
  expect(await writerOf(encode(canvas, 'image/png'))).toBe('page');
});

test('one that is only slow writes the pictures that come later', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  let run!: (_: void) => void;
  begin = () => new Promise<void>((resolve) => (run = resolve));
  const { canvas } = drawing();
  const first = writerOf(encode(canvas, 'image/png'));
  await vi.advanceTimersByTimeAsync(2000);
  expect(await first).toBe('page');
  run();
  await vi.waitFor(async () => expect(await writerOf(encode(canvas, 'image/png'))).toBe('worker'));
  expect(workers).toHaveLength(1);
});

test('if it breaks later on, the page writes what it was at, and whatever comes after that', async () => {
  const { canvas } = drawing();
  expect(await writerOf(encode(canvas, 'image/png'))).toBe('worker');
  makeFile = () => new Promise(() => {});
  const files = [encode(canvas, 'image/png'), encode(canvas, 'image/jpeg')].map(writerOf);
  const before = inWorker.length;
  await vi.waitFor(() => expect(inWorker).toHaveLength(before + 2));
  workers[0]!.onerror!(new Event('error'));
  expect(await Promise.all(files)).toEqual(['page', 'page']);
  expect(await writerOf(encode(canvas, 'image/png'))).toBe('page');
  expect(workers.map(({ ended }) => ended)).toEqual([true]);
});

test('a picture is let go of as soon as its file is there, or cannot be made', async () => {
  const { canvas } = drawing();
  await encode(canvas, 'image/png');
  makeFile = async () => refuse('EncodingError')();
  await encode(canvas, 'image/png');
  // The two colours of the check are the first one. A canvas without any size would keep its picture, and so would one that only gets smaller.
  expect(inWorker.map(({ width, height, rows }) => [width, height, rows])).toEqual(Array(3).fill([1, 1, []]));
  // All that is left on the page are the small ones that show whether a copy is empty.
  expect(onPage.map(({ width, height }) => [width, height])).toEqual(Array(3).fill([[0, 0], [64, 64]]).flat());
});

test('a PNG can tell that its canvas had no alpha, and only the page writes such a one', async () => {
  const { canvas } = drawing();
  Object.assign(canvas, { getContextAttributes: () => ({ alpha: false }) });
  expect(await writerOf(encode(canvas, 'image/png'))).toBe('page');
  expect(await writerOf(encode(canvas, 'image/jpeg'))).toBe('worker');
});

test('nothing goes to a worker in a browser that is not believed', async () => {
  await expect(encode(drawing(undefined, () => 255).canvas, 'image/png')).rejects.toThrow(ReadBackError);
  expect(workers).toHaveLength(0);
});

test('what the worker cannot write, the page does not either once it may no longer read the canvas', async () => {
  let isAllowed = true;
  const { canvas, asked } = drawing(undefined, (drawn) => (isAllowed ? drawn : 255));
  await encode(canvas, 'image/png');
  makeFile = async () => {
    isAllowed = false;
    return refuse('EncodingError')();
  };
  await expect(encode(canvas, 'image/png')).rejects.toThrow(ReadBackError);
  expect(asked).not.toContain('toBlob');
});
