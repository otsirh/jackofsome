import type { LoadError } from '@jackofsome/kit';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// Both sides of the decoder as they are, the one in the page and the one in the worker. Around them stand a browser and
// a site made of a few lines, whose files may fail to arrive.

/** The site either has a file, or sends its home page in place of it, or does not answer at all. Or the connection hangs, and nobody knows. */
type Answer = 'file' | 'home page' | 'nothing' | 'silence';
let script: Answer;
let program: Answer;
/** The script that the home page starts with, or nothing if it does not come either. */
let latest: string | null;
/** What happens on the way, when the home page is asked for. */
let meanwhile: () => void;
/** Every file that was asked for, and past the browser's caches or not. */
let asked: string[];
let workers: StandInWorker[];
/** Whether this browser can run libheif's program. */
let runs: boolean;
/** How many times the program has been started, and what goes wrong with the next photos. */
let starts: number;
let faults: ('breaks' | 'finds nothing')[];

const PROGRAM = [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0];
const FIRST_SCRIPT = '/assets/index-old.js';
const homePage = () => new Response(`<!doctype html><script type="module" crossorigin src="${latest}"></script>`, { headers: { 'Content-Type': 'text/html' } });
const lost = () => Promise.reject(new TypeError('Failed to fetch'));

// There is no screen here, only what it would show.
vi.mock('react', async (original) => ({ ...(await original<object>()), useSyncExternalStore: (_: unknown, now: () => unknown) => now() }));

/** libheif itself: it starts at once when it is given its program. */
vi.mock('libheif-js/libheif-wasm/libheif.js', () => ({
  default({ wasmBinary }: { wasmBinary: ArrayBuffer }) {
    if (!runs || new Uint8Array(wasmBinary)[1] !== PROGRAM[1]) throw new Error('Aborted(CompileError)');
    starts++;
    let fault: (typeof faults)[number] | undefined;
    return {
      HeifDecoder: class {
        /** A photo is as wide as its first byte says. In a broken one there is no picture. */
        decode([width]: Uint8Array) {
          fault = faults.shift();
          return width && fault !== 'finds nothing' ? [{ handle: width, get_width: () => width, get_height: () => 1, is_primary: () => true, free() {} }] : [];
        }
      },
      heif_js_decode_image2(width: number) {
        if (fault === 'breaks') throw new Error('memory access out of bounds');
        return { channels: [{ data: new Uint8Array(width * 4), stride: width * 4 }] };
      },
      heif_image_release() {},
      heif_colorspace: {},
      heif_chroma: {},
    };
  },
}));

class StandInWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  ended = false;
  /** Ended while its script was on the way. That can crash Safari, together with the page. */
  endedTooSoon = false;
  private isOnTheWay = true;
  private readonly inside = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage: (data: unknown) => this.later(() => this.onmessage?.({ data })),
  };
  private static last = Promise.resolve();
  /** One after another, because here they all share the same `self`. */
  private readonly started = (StandInWorker.last = StandInWorker.last.then(() => this.start()));

  constructor() {
    workers.push(this);
  }
  postMessage(data: unknown) {
    void this.started.then(() => this.later(() => this.inside.onmessage?.({ data })));
  }
  terminate() {
    this.endedTooSoon ||= this.isOnTheWay;
    this.ended = true;
  }
  private async start() {
    if (this.ended) return;
    asked.push('script');
    // Never sooner than in the next turn, as from a network.
    await new Promise((resolve) => setImmediate(resolve));
    this.isOnTheWay = false;
    // No browser says more than that something went wrong.
    if (script !== 'file') return this.later(() => this.onerror?.(new Event('error')));
    vi.stubGlobal('self', this.inside);
    vi.resetModules();
    await import('../src/heic.worker.ts');
  }
  private later(act: () => void) {
    setImmediate(() => this.ended || act());
  }
}

let decodeHeic: (file: Blob, givenUp?: AbortSignal) => Promise<{ width: number }>;
let useMissing: () => LoadError | null;

beforeEach(async () => {
  [script, program, latest, asked, workers, runs, starts, faults, meanwhile] = ['file', 'file', FIRST_SCRIPT, [], [], true, 0, [], () => {}];
  vi.stubGlobal('Worker', StandInWorker);
  vi.stubGlobal('ImageData', class { constructor(readonly data: unknown, readonly width: number) {} });
  vi.stubGlobal('createImageBitmap', async ({ width }: { width: number }) => ({ width }));
  vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/resize', querySelector: (selector: string) => (selector.includes(FIRST_SCRIPT) ? {} : null) });
  vi.stubGlobal('fetch', async (address: string, { cache }: RequestInit = {}) => {
    if (address === '/') {
      meanwhile();
      return latest === null ? lost() : homePage();
    }
    const isScript = address.includes('heic.worker');
    asked.push(`${isScript ? 'script' : 'program'}${cache === 'reload' ? ' past the caches' : ''}`);
    const answer = isScript ? script : program;
    if (answer === 'silence') return new Promise(() => {});
    return answer === 'nothing' ? lost() : answer === 'home page' ? homePage() : new Response(Uint8Array.from(PROGRAM));
  });
  vi.resetModules();
  ({ decodeHeic } = (await import('../src/heic.ts')) as never);
  ({ useMissing } = await import('@jackofsome/kit'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const photo = (width: number) => new Blob([Uint8Array.of(width)]);
const broken = () => new Blob([Uint8Array.of(0)]);
/** The width that a photo came out with, or why it did not come out: the reason why the decoder is not here, or an error of any other kind. */
const outcome = (file: Blob) => decodeHeic(file).then(({ width }) => width, (error: { reason?: string }) => error.reason ?? 'cannot be opened');
/** What failed, to be tried again. */
const failure = (file: Blob): Promise<{ again: () => Promise<unknown> }> => decodeHeic(file).then(() => Promise.reject(new Error('It opened')), (error) => error);
const atWork = () => workers.filter((worker) => !worker.ended).length;

test('many photos are opened by one decoder', async () => {
  expect(await Promise.all([outcome(photo(3)), outcome(photo(4))])).toEqual([3, 4]);
  expect(await outcome(photo(5))).toBe(5);
  expect(asked.toSorted()).toEqual(['program', 'script']);
});

test('a photo that is broken is not blamed on the network, and the next one opens', async () => {
  expect(await outcome(broken())).toBe('cannot be opened');
  expect(await outcome(photo(3))).toBe(3);
  expect(workers).toHaveLength(1);
});

test.each(['breaks', 'finds nothing'] as const)('a decoder that %s at a healthy photo is started anew and has another try, without a word', async (fault) => {
  faults = [fault, fault];
  expect(await Promise.all([outcome(photo(3)), outcome(photo(4))])).toEqual([3, 4]);
  expect(starts).toBe(3);
  expect(workers).toHaveLength(1);
});

test('a photo that breaks it each time cannot be opened, and the next one opens', async () => {
  faults = ['breaks', 'finds nothing', 'breaks'];
  expect(await outcome(photo(3))).toBe('cannot be opened');
  expect(await outcome(photo(4))).toBe(4);
  expect(starts).toBe(4);
});

test('nor is a browser that cannot run the decoder', async () => {
  runs = false;
  expect(await outcome(photo(3))).toBe('cannot be opened');
});

test.each<[string, () => void]>([
  ['the script', () => (script = 'nothing')],
  ['the program', () => (program = 'nothing')],
  ['the script, with the home page in its place,', () => (script = 'home page')],
  ['the program, with the home page in its place,', () => (program = 'home page')],
])('when %s does not come, the photo is not to blame, and opens as soon as it is here', async (_, lose) => {
  for (const [reason, home] of [['offline', null], ['updated', '/assets/index-new.js'], ['failed', FIRST_SCRIPT]] as const) {
    lose();
    latest = home;
    const before = await failure(photo(3));
    expect(before).toMatchObject({ reason });
    // Nothing is left of a decoder that did not start.
    expect(atWork()).toBe(0);

    [script, program, latest] = ['file', 'file', FIRST_SCRIPT];
    await before.again();
    expect(await outcome(photo(3))).toBe(3);
    expect(atWork()).toBe(1);
    // One that breaks later on is not kept either.
    workers.at(-1)!.onerror!(new Event('error'));
    expect(atWork()).toBe(0);
  }
});

test('whoever has other photos to go on with hears after a second that the decoder is long in coming', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  program = 'silence';
  const said = vi.fn();
  void outcome(photo(3)).then(said);
  await vi.waitFor(() => expect(asked).toEqual(['program']));
  await vi.advanceTimersByTimeAsync(900);
  expect(said).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  expect(said).toHaveBeenCalledWith('slow');
  // Of many photos only the first one waits, or the pictures behind them would wait a second for each.
  expect(await outcome(photo(4))).toBe('slow');
  expect(asked).toEqual(['program']);
});

test('a photo that can be given up waits for the decoder until then, and is opened once that is here', async () => {
  [program, latest] = ['nothing', null];
  const stop = new AbortController();
  const wanted = decodeHeic(photo(3), new AbortController().signal);
  const unwanted = decodeHeic(photo(4), stop.signal);
  await vi.waitFor(() => expect(useMissing()?.reason).toBe('offline'));
  stop.abort();
  await expect(unwanted).rejects.toBe(stop.signal.reason);

  [program, latest] = ['file', FIRST_SCRIPT];
  await useMissing()!.again();
  expect(await wanted).toEqual({ width: 3 });
  expect(useMissing()).toBeNull();
});

test.each<[Answer, Answer]>([
  ['nothing', 'file'], ['home page', 'file'], ['file', 'nothing'], ['file', 'home page'], ['nothing', 'nothing'], ['home page', 'home page'],
])('no worker is ended while its script is on the way, since that can crash Safari (program: %s, script: %s)', async (...answers) => {
  [program, script] = answers;
  await failure(photo(3));
  expect(workers.filter(({ endedTooSoon }) => endedTooSoon)).toHaveLength(0);
});

test('a file that is lost once is asked for again, past the caches, before anybody is bothered', async () => {
  // What comes in its place may be kept for as long as the file itself would have been.
  script = 'home page';
  meanwhile = () => (script = 'file');
  expect(await outcome(photo(3))).toBe(3);
  expect(asked.toSorted()).toEqual(['program', 'program past the caches', 'script', 'script', 'script past the caches']);
});

describe('in the course of time', () => {
  // The rest of what this file does without a real browser goes by turns, and not by the clock.
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));

  test('a decoder that is not here is not asked for anew by every photo in a row, but by a later one', async () => {
    [script, latest] = ['nothing', null];
    for (let count = 0; count < 5; count++) expect(await outcome(photo(3))).toBe('offline');
    expect(workers).toHaveLength(1);
    script = 'file';
    await vi.advanceTimersByTimeAsync(3000);
    expect(await outcome(photo(3))).toBe(3);
  });

  test('a decoder without work is let go, and the next photo gets a new one', async () => {
    expect(await outcome(photo(3))).toBe(3);
    await vi.advanceTimersByTimeAsync(19_000);
    expect(await outcome(photo(4))).toBe(4);
    await vi.advanceTimersByTimeAsync(19_000);
    expect(atWork()).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(atWork()).toBe(0);
    expect(await outcome(photo(5))).toBe(5);
    expect(workers).toHaveLength(2);
  });

  test('so is one that has come at last, when the photo is no longer wanted', async () => {
    [script, latest] = ['nothing', null];
    const before = await failure(photo(3));
    script = 'file';
    await before.again();
    expect(atWork()).toBe(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(atWork()).toBe(0);
  });
});
