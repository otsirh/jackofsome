import { setImmediate as turn } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { filesOf, read } from './code.ts';

// What a real Chromium does is looked at in `little-room.spec.ts` of the shell. Here each turn can be made to fail.

type Blobs = typeof import('../src/blobs.ts');
let blobs: Blobs;

const RealBlob = Blob;
const RealArrayBuffer = ArrayBuffer;
/** How many bytes there is room for, of the files that a page makes, and how many of them are taken up. */
let room: number;
let taken: number;
/** So many of these are of files that nobody has any more. */
let wasted: number;
/** How many milliseconds after it was asked for memory the browser has looked for what nobody has any more, and how much later the store hears of it. */
let slowness: number;
let lateness: number;
/** How much memory was asked for so far, and how much of that before the browser listens. */
let asked: number;
let unheard: number;
/** How many files the page has made. */
let made: number;

/** As in Chromium, one that has no room is made all the same. */
class StoredBlob extends RealBlob {
  private readonly isEmpty: boolean;
  constructor(parts: BlobPart[], options?: BlobPropertyBag) {
    super(parts, options);
    made++;
    this.isEmpty = taken + this.size > room;
    if (!this.isEmpty) taken += this.size;
  }
  override slice(...range: Parameters<Blob['slice']>): Blob {
    const part = super.slice(...range);
    return this.isEmpty ? Object.assign(part, { arrayBuffer: () => Promise.reject(new DOMException('', 'NotReadableError')) }) : part;
  }
}

/** Once 64 MB are asked for, the browser looks for what nobody has any more. After a page has taken much, not at once. */
class AskedFor extends RealArrayBuffer {
  constructor(size: number) {
    // Nothing is written to it, so a small one does as well.
    super(0);
    asked += size;
    if (asked < unheard + 2 ** 26) return;
    setTimeout(() => {
      const found = wasted;
      wasted = 0;
      setTimeout(() => void (taken -= found), lateness);
      tellOfAll();
    }, slowness);
  }
  override get byteLength() {
    return 2 ** 24;
  }
}

/** The place that a browser keeps for the files of a site: folders by their names, and in them files by theirs. */
let aside: Map<string, Map<string, Blob>>;
/** How many bytes may lie there. */
let quota: number;
let isRefused: boolean;
/** What the pages that are open hold. */
let locks: string[];
let kept: Map<string, string>;
const missing = () => new DOMException('', 'NotFoundError');

const handleOf = (files: Map<string, Blob>, name: string) => ({
  async createWritable() {
    const parts: BlobPart[] = [];
    return {
      async write(part: BlobPart) {
        const size = (all: Blob[]) => all.reduce((sum, file) => sum + file.size, 0);
        const others = [...aside.values()].flatMap((folder) => [...folder.values()]);
        if (size(others) + new RealBlob([...parts, part]).size > quota) throw new DOMException('', 'QuotaExceededError');
        parts.push(part);
      },
      async close() {
        files.set(name, new RealBlob(parts));
      },
      async abort() {},
    };
  },
  getFile: async () => files.get(name)!,
});

const root = {
  async getDirectoryHandle(name: string, { create = false } = {}) {
    if (!aside.has(name) && !create) throw missing();
    if (!aside.has(name)) aside.set(name, new Map());
    const files = aside.get(name)!;
    return {
      async getFileHandle(name: string) {
        // It is there from then on, with nothing in it.
        files.set(name, new RealBlob([]));
        return handleOf(files, name);
      },
      async removeEntry(name: string) {
        if (!files.delete(name)) throw missing();
      },
    };
  },
  async removeEntry(name: string) {
    if (!aside.delete(name)) throw missing();
  },
  async *keys() {
    yield* [...aside.keys()];
  },
};

/** The files that nobody has any more, and that the browser has still to find. */
const forgotten = new Set<Blob>();
/** The browser has looked: those are gone, and with them all that was never more than a sign of it. */
let tellOfAll: () => void;
class Registry {
  private readonly all = new Map<unknown, () => void>();
  constructor(tell: (then: () => void) => void) {
    tellOfAll = () => {
      const gone = [...forgotten, ...[...this.all.keys()].filter((what) => !(what instanceof RealBlob))];
      forgotten.clear();
      for (const what of gone) {
        const then = this.all.get(what);
        this.all.delete(what);
        if (then) tell(then);
      }
    };
  }
  register(what: unknown, then: () => void) {
    this.all.set(what, then);
  }
}

/** Another page of the site, with nothing of what the one before had in hand. */
async function openPage() {
  vi.resetModules();
  blobs = await import('../src/blobs.ts');
}

beforeEach(async () => {
  vi.useFakeTimers();
  [room, taken, wasted, slowness, lateness, asked, unheard, made] = [10, 0, 0, 20, 20, 0, 0, 0];
  forgotten.clear();
  [aside, quota, isRefused, locks, kept] = [new Map(), 1000, false, [], new Map()];
  vi.stubGlobal('Blob', StoredBlob);
  vi.stubGlobal('ArrayBuffer', AskedFor);
  vi.stubGlobal('FinalizationRegistry', Registry);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: string) => kept.set(name, value), removeItem: (name: string) => kept.delete(name),
  });
  vi.stubGlobal('navigator', {
    userAgentData: {},
    storage: {
      getDirectory: async () => {
        if (isRefused) throw new DOMException('', 'SecurityError');
        return root;
      },
    },
    locks: {
      request(name: string, act: () => Promise<unknown>) {
        locks.push(name);
        return Promise.resolve().then(act);
      },
      query: async () => ({ held: ['someone-elses', ...locks].map((name) => ({ name })) }),
    },
  });
  await openPage();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Lets the time pass that the page waits for meanwhile, and no more than that. */
async function inTime<T>(work: Promise<T>): Promise<T> {
  let isOver = false;
  const end = () => void (isOver = true);
  // What goes wrong is for whoever looks at the work.
  work.then(end, end);
  for (let time = 0; time < 20_000 && !isOver; time += 10) await vi.advanceTimersByTimeAsync(10);
  return work;
}
const make = (text: string) => inTime(blobs.wholeBlob([text], 'text/plain'));
/** All that lies in the other place, folder by folder. */
const inFolders = () => Promise.all([...aside.values()].map((files) => Promise.all([...files.values()].map((file) => file.text()))));

describe('a file that the page makes', () => {
  test('is made once if there is room, and no memory is asked for', async () => {
    const file = await make('123456');
    expect([await file.text(), file.type, made, asked]).toEqual(['123456', 'text/plain', 1, 0]);
  });

  test.each([
    ['within some 20 ms', 20, 20, 2],
    ['after a while, on a slow computer', 2500, 20, 2],
    ['soon, and the store hears of it late', 20, 300, 3],
  ])('is made again once the browser has thrown away what nobody has any more: %s', async (_, looksAfter, hearsAfter, times) => {
    [taken, wasted, slowness, lateness] = [8, 8, looksAfter, hearsAfter];
    expect(await (await make('123456')).text()).toBe('123456');
    expect([made, aside.size]).toEqual([times, 0]);
  });

  test('is made again soon, also if the browser does not listen the first time', async () => {
    [taken, wasted, unheard] = [8, 8, 2 ** 27];
    const start = performance.now();
    expect(await (await make('123456')).text()).toBe('123456');
    expect([made, aside.size]).toEqual([2, 0]);
    expect(performance.now() - start).toBeLessThan(300);
  });

  test('is not waited for without end if the browser does not look', async () => {
    slowness = 1e9;
    expect(await (await make('more than there is room for')).text()).toBe('more than there is room for');
    expect(aside.size).toBe(1);
  });

  test('may be longer than any array that a browser takes for one', async () => {
    const given: BlobPart[] = [];
    // As in Chromium and in Firefox.
    vi.stubGlobal('Blob', class {
      /** Of an empty one nobody asks whether it is whole. */
      readonly size = 0;
      constructor(parts: BlobPart[]) {
        if (parts.some((part) => part instanceof Uint8Array && part.length >= 2 ** 31)) throw new RangeError('The ArrayBuffer/ArrayBufferView size exceeds the supported range.');
        given.push(...parts);
      }
    });
    // Nothing is written to it, so it takes up next to nothing.
    const long = new Uint8Array(2 ** 31 + 5);
    const end = new RealBlob(['the end']);
    await inTime(blobs.wholeBlob(['the start', long, end], 'text/plain'));
    const [start, one, two, three, last] = given as [string, Uint8Array, Uint8Array, Uint8Array, Blob];
    expect([start, last]).toEqual(['the start', end]);
    expect([one, two, three].map(({ byteOffset, length }) => [byteOffset, length])).toEqual([[0, 2 ** 30], [2 ** 30, 2 ** 30], [2 ** 31, 5]]);
  });

  test('may be none, when a canvas has nothing to give', async () => {
    await expect(inTime(blobs.withRoom(() => null))).resolves.toBeNull();
    expect(asked).toBe(0);
  });

  test('is only asked about in the browser that makes some with nothing in them', async () => {
    const empty = new Blob(['more than there is room for']);
    await expect(blobs.isWhole(empty)).resolves.toBe(false);
    await expect(blobs.isWhole(new Blob(['a']))).resolves.toBe(true);
    await expect(blobs.isWhole(new Blob([]))).resolves.toBe(true);
    vi.stubGlobal('navigator', {});
    await expect(blobs.isWhole(empty)).resolves.toBe(true);
  });

  test('goes to the other place at once, for as long as there is nothing to throw away', async () => {
    const tries = async () => {
      const before = made;
      await expect(inTime(blobs.withRoom(() => new Blob(['more than there is room for'])))).resolves.toBeUndefined();
      return made - before;
    };
    expect(await tries()).toBe(3);
    expect(await tries()).toBe(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await tries()).toBe(3);
  });
});

describe('what has no room is put where a browser keeps the files of a site', () => {
  test('in a folder of the page, and it is the same file', async () => {
    const parts = ['one ', new TextEncoder().encode('two '), new RealBlob(['three'])];
    const file = await inTime(blobs.wholeBlob(parts, 'text/plain'));
    expect([await file.text(), file.type, file.size]).toEqual(['one two three', 'text/plain', 13]);
    await make('another long one');
    expect(await inFolders()).toEqual([['one two three', 'another long one']]);
    expect(locks).toEqual([`jackofsome:files:${[...aside.keys()][0]}`]);
  });

  test('and when that is full too, those go that nobody has any more, one after another', async () => {
    quota = 80;
    const files = [];
    const there = async () => (await inFolders())[0]!.map((text) => text.split(' ')[0]);
    for (const name of ['first', 'second', 'third', 'fourth']) files.push(await make(`${name} of them`.padEnd(20)));
    for (const at of [1, 0, 3]) forgotten.add(files[at]!);
    await make('fifth of them');
    expect(await there()).toEqual(['first', 'third', 'fourth', 'fifth']);
    await make('sixth of them, and as long as two');
    expect(await there()).toEqual(['third', 'fifth', 'sixth']);
  });

  setFlagsFromString('--expose-gc');
  const look = runInNewContext('gc') as () => void;
  /** Whether anybody has the file, once the browser has really looked. */
  const isThere = async (file: WeakRef<Blob>) => {
    await turn();
    look();
    return file.deref() !== undefined;
  };

  test('but a file that the browser is still saving is not one of those: it is held on to for as long as that may take', async () => {
    const given = (time: number) => {
      const file = new RealBlob(['signed']);
      if (time > 0) blobs.keepWhole(file, time);
      return new WeakRef(file);
    };
    const [other, saved] = [given(0), given(60_000)];
    expect([await isThere(other), await isThere(saved)]).toEqual([false, true]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await isThere(saved)).toBe(false);
  });

  test('nor is one that went into another file, for as long as anybody has that', async () => {
    room = 100;
    const pack = async () => {
      const picture = new Blob(['picture']);
      return { picture: new WeakRef(picture), archive: [await inTime(blobs.wholeBlob([picture, 'end'], 'application/zip'))] };
    };
    const { picture, archive } = await pack();
    expect([await archive[0]!.text(), aside.size]).toEqual(['pictureend', 0]);
    expect(await isThere(picture)).toBe(true);
    archive.pop();
    expect(await isThere(picture)).toBe(false);
  });

  test('nor one that has an address, for as long as it has it', async () => {
    const give = () => {
      const picture = new RealBlob(['picture']);
      return { picture: new WeakRef(picture), address: blobs.addressOf(picture) };
    };
    const { picture, address } = give();
    expect([address.startsWith('blob:'), await isThere(picture)]).toEqual([true, true]);
    blobs.endAddress(address);
    expect(await isThere(picture)).toBe(false);
  });

  test('if it fits nowhere, whoever asks for it hears so, and no part of it stays behind', async () => {
    quota = 20;
    await expect(inTime(blobs.wholeBlob(['a part that fits', 'and one that does not'], 'text/plain'))).rejects.toMatchObject({ reason: 'noRoom' });
    expect(await inFolders()).toEqual([[]]);
    expect(await (await make('now it fits')).text()).toBe('now it fits');
  });

  test('where there is no such place, or no room in it, what has been let go of since is looked for each time', async () => {
    isRefused = true;
    await make('123456');
    await expect(make('234567')).rejects.toMatchObject({ reason: 'noRoom' });
    wasted = 6;
    expect(await (await make('345678')).text()).toBe('345678');
  });

  test('a browser that gives out no such place may do so later', async () => {
    isRefused = true;
    await expect(make('more than there is room for')).rejects.toMatchObject({ reason: 'noRoom' });
    expect([locks, [...kept]]).toEqual([[], []]);
    isRefused = false;
    expect(await (await make('more than there is room for')).text()).toBe('more than there is room for');
  });
});

describe('nothing stays there', () => {
  const leave = (persisted = false) => {
    window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted }));
    return vi.advanceTimersByTimeAsync(0);
  };

  test('once the page is left, unless the browser keeps it, or is still saving', async () => {
    await make('more than there is room for');
    await leave(true);
    expect(aside.size).toBe(1);
    blobs.keepWhole(new Blob(['saved']), 60_000);
    await vi.advanceTimersByTimeAsync(59_000);
    await leave();
    expect(aside.size).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    await leave();
    expect(aside.size).toBe(0);
  });

  test('of a page that came to its end in another way, when the site is opened the next time', async () => {
    await make('of the first page');
    await openPage();
    await make('of the second page');
    // The phone has ended the first one. The second is still open in another tab.
    locks.shift();
    await openPage();
    await blobs.clearAside();
    expect(await inFolders()).toEqual([['of the second page']]);
    locks = [];
    await blobs.clearAside();
    expect([aside.size, [...kept]]).toEqual([0, []]);
  });

  test('and where nothing was ever put, nobody looks', async () => {
    const looked = vi.spyOn(navigator.storage, 'getDirectory');
    await blobs.clearAside();
    expect(looked).not.toHaveBeenCalled();
    // Cleared by hand, or refused since.
    await make('more than there is room for');
    isRefused = true;
    await expect(blobs.clearAside()).resolves.toBeUndefined();
  });

  test('a page that begins to put something there just then is not overlooked the next time', async () => {
    await make('of the first page');
    locks = [];
    const { query } = navigator.locks;
    navigator.locks.query = async () => {
      const before = await query();
      await openPage();
      await make('of the second page');
      return before;
    };
    await blobs.clearAside();
    expect(await inFolders()).toEqual([['of the second page']]);
    expect([...kept]).toEqual([['jackofsome:files:aside', [...aside.keys()][0]]]);
  });
});

describe('bytes as a stream come in small pieces, all of them and in their order, and without a file', () => {
  test.each([
    ['nothing at all', [], []],
    ['a few parts', [40_000, 0, 3], [16_384, 16_384, 7235]],
    ['parts as long as a piece', [16_384, 16_384], [16_384, 16_384]],
    // So many cannot be handed to a function one by one.
    ['a great many parts', Array.from({ length: 200_000 }, (_, at) => at % 3), [...Array.from({ length: 12 }, () => 16_384), 3391]],
  ])('%s', async (_, lengths, expected) => {
    let next = 0;
    const all = lengths.map((length) => Uint8Array.from({ length }, () => next++ % 251));
    const pieces: Uint8Array[] = [];
    for await (const piece of blobs.inParts(all)) pieces.push(piece);
    expect(pieces.map(({ length }) => length)).toEqual(expected);
    expect(Buffer.concat(pieces).equals(Buffer.concat(all))).toBe(true);
    expect(made).toBe(0);
  });
});

/** One that is made past the kit can come out empty, and nobody would hear of it. */
test('no file is made anywhere without a look whether there was room for it', () => {
  // What the browser tests are written with is not a part of the site.
  const making = filesOf('{apps,packages,tools}/*/src/**/*.{ts,tsx}', ['packages/e2e/**'])
    .filter((file) => /new Blob\(|\.toBlob\(|\.convertToBlob\(|\.blob\(\)/.test(read(file)));
  expect(making).toEqual([
    // Looked at where the page gets it.
    'packages/image/src/encodeInWorker.ts', 'packages/image/src/scale.ts',
    // A dot, and the line by which a worker is begun.
    'packages/image/src/svg.ts', 'packages/kit/src/worker.ts',
    'packages/kit/src/blobs.ts',
    // Looked at if the browser cannot open it.
    'tools/pdf-compress/src/codec.ts',
  ].sort());
});
