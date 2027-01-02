import { breathe } from './breathe.ts';
import { FileError } from './reading.ts';
import { toolStorage } from './storage.ts';

/*
 * Chromium keeps the files that pages make in a store of its own. That has less room than one would think: in a private
 * window 2 GB on a computer, and on a phone with 4 GB of memory 40 MB for all such windows together. In a usual one it may
 * take a part of the disk as well. A file that has no room there is made all the same, with its size and its type, and
 * nobody says a word. But nothing can be read from it, and whoever is to save it never gets it.
 *
 * What nobody has any more goes on taking up room until the browser looks for it, and it does not look because of a full
 * store. On a phone the sixth photo came out empty, though the five before it were long gone. (Measured on 2027-01-02 in
 * Chrome 113 on Android 14 and in Chrome 134 on Android 16.)
 */

/** Whether the browser has all of a file that it has just made. Only Chromium, which alone has `userAgentData`, makes some that it has nothing of. */
export async function isWhole(file: Blob): Promise<boolean> {
  if (!('userAgentData' in navigator) || file.size === 0) return true;
  return file.slice(-1).arrayBuffer().then(() => true, () => false);
}

/** For so many milliseconds after it was of no use, nothing is thrown away again. All that is made meanwhile goes to the other place at once. */
const FULL_FOR = 10_000;
let fullUntil = 0;

/**
 * The file that `make` makes, or null if that is what it gives. If there is no room for it, what nobody has any more is
 * thrown away, and it is made once more. Undefined if there is none even then.
 */
export async function withRoom<T extends Blob | null>(make: () => T | Promise<T>): Promise<T | undefined> {
  for (const time of [100, 400, 0]) {
    const file = await make();
    if (!file || (await isWhole(file))) return file;
    if (performance.now() < fullUntil) return undefined;
    if (time > 0) await throwAway(time);
  }
  fullUntil = performance.now() + FULL_FOR;
  return undefined;
}

/** What is to be done once the browser has found that nobody has a thing any more. */
const whenGone = new FinalizationRegistry<() => void>((then) => then());
const pause = (time: number) => new Promise<void>((resolve) => void setTimeout(resolve, time));

/** It looks within some 20 milliseconds, and on a slow or busy computer it can take a hundred times as long. */
const LOOKS_WITHIN = 3000;

/**
 * Nobody has this any more once the page asks for memory, so when it is gone, the browser has looked. It was there before, as the
 * files were. Among what is new the browser looks by itself all the time, and among nothing else.
 */
let sign: object = {};

/**
 * Once a page has asked for much memory, Chromium looks for what nobody has any more, and finds the files too. None of this
 * memory is ever written to, so it takes up nothing. How much is enough goes by what the page has already: for one with next to
 * nothing it is 128 MB, and with photos of 600 MB four times as much. In a worker nothing of this is done for the page, or the
 * other way round: see `encodeInWorker.ts` of the images.
 */
async function throwAway(time: number): Promise<void> {
  let hasLooked = false;
  const looked = new Promise<void>((resolve) => whenGone.register(sign, resolve)).then(() => void (hasLooked = true));
  sign = {};
  for (let wait = 50, all = 0, many = 8; !hasLooked && all < LOOKS_WITHIN; all += wait, wait *= 2, many = Math.min(many * 2, 128)) {
    try {
      // All at once. One after another they would be among what is new and gone, and nothing more would come of it.
      Array.from({ length: many }, () => new ArrayBuffer(2 ** 24));
    } catch {
      // It has looked before it says that there is none.
    }
    await Promise.race([looked, pause(wait)]);
  }
  // The store hears of it a moment later.
  await pause(time);
}

/** What a file is made of. */
type Part = ArrayBuffer | Blob | Uint8Array<ArrayBuffer> | string;

/** No browser makes a file of an array of 2 GB and more, and they all make one of several that come to as much. (Chromium 158 and Firefox 159.) */
const LONGEST = 2 ** 30;

/** The same, with long arrays in several parts. Two scanned books in one PDF can be longer than any browser takes at once. */
export const inShorter = (parts: Part[]): Part[] => parts.flatMap((part): Part | Part[] => {
  if (!(part instanceof ArrayBuffer || part instanceof Uint8Array) || part.byteLength <= LONGEST) return part;
  const bytes = part instanceof ArrayBuffer ? new Uint8Array(part) : part;
  return Array.from({ length: Math.ceil(bytes.length / LONGEST) }, (_, index) => bytes.subarray(index * LONGEST, (index + 1) * LONGEST));
});

/** A file of these parts that can be read and saved, whatever room the browser has for those that a page makes. Throws a `FileError` if there is none anywhere. */
export async function wholeBlob(all: Part[], type: string): Promise<Blob> {
  const parts = inShorter(all);
  let cause: unknown;
  for (let round = 1; round <= 2; round++) {
    const file = await withRoom(() => new Blob(parts, { type }));
    if (file) {
      madeOf.set(file, parts.filter((part) => part instanceof Blob));
      return file;
    }
    try {
      return await putAside(parts, type);
    } catch (error) {
      cause = error;
      // Then all there is to hope for is that there is something to throw away.
      fullUntil = 0;
    }
  }
  throw new FileError('noRoom', { cause });
}

// ------------------------------------------------------------ the other place

const settings = toolStorage('files');
/** What the locks are called by which a page shows that it is still there. */
const LOCK = 'jackofsome:files:';

/** The folder of this page among the files that a browser keeps for a site. Nobody else gets to see those. */
let folder: Promise<FileSystemDirectoryHandle> | undefined;
/** The files in it that nobody here has any more, in the order in which they were let go of. */
const left: string[] = [];
/** What the browser was given to save, and may still be reading. Its address holds the file, but not its place. */
const inUse = new Set<Blob>();
/** The files that have an address for longer, by these. */
const addressed = new Map<string, Blob>();
/** The files that went into another one. A browser does not copy them for that, so they have to stay in their place as long as it is there. */
const madeOf = new WeakMap<Blob, Part[]>();

/** An address for a file that was made here, and may lie in the other place. That stays its own until `endAddress()`. */
export function addressOf(file: Blob): string {
  const address = URL.createObjectURL(file);
  addressed.set(address, file);
  return address;
}

export function endAddress(address: string): void {
  URL.revokeObjectURL(address);
  addressed.delete(address);
}

/**
 * A browser has another place for files that a site wants to keep. Here it is only for what has no room where it belongs, and
 * nothing stays there: the page takes its own away when it is left.
 */
async function putAside(parts: Part[], type: string): Promise<Blob> {
  const place = await (folder ??= makeFolder().catch((error: unknown) => {
    folder = undefined;
    throw error;
  }));
  const name = crypto.randomUUID();
  for (;;) {
    try {
      const entry = await place.getFileHandle(name, { create: true });
      const writing = await entry.createWritable();
      try {
        for (const part of parts) await writing.write(part);
      } catch (error) {
        await writing.abort();
        throw error;
      }
      await writing.close();
      const file = await entry.getFile();
      const typed = file.slice(0, file.size, type);
      whenGone.register(typed, () => void left.push(name));
      return typed;
    } catch (error) {
      // There is an end to the room here too. Then those go that nobody has any more, one after another.
      const first = left.shift();
      await place.removeEntry(first ?? name).catch(() => {});
      if (!first) throw error;
    }
  }
}

async function makeFolder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  const name = crypto.randomUUID();
  // In this order: see `clearAside()`.
  await new Promise<void>((resolve, reject) => {
    const untilGone = () => {
      resolve();
      return new Promise<never>(() => {});
    };
    navigator.locks.request(LOCK + name, untilGone).catch(reject);
  });
  settings.set('aside', name);
  const own = await root.getDirectoryHandle(name, { create: true });
  window.addEventListener('pagehide', ({ persisted }) => {
    // Whoever goes back to a page that the browser has kept finds all as it was. And a file that is being saved is not to end in the middle.
    if (!persisted && inUse.size === 0) void root.removeEntry(name, { recursive: true }).catch(() => {});
  });
  return own;
}

/** The browser was given this file to save, and may take as long to read it. On a phone it asks the person first. */
export function keepWhole(file: Blob, time: number): void {
  inUse.add(file);
  setTimeout(() => inUse.delete(file), time);
}

/** Takes away what pages have left behind that were not there any more to do it, as when a phone ends the browser. */
export async function clearAside(): Promise<void> {
  const last = settings.get('aside');
  if (!last) return;
  try {
    const root = await navigator.storage.getDirectory();
    const names: string[] = [];
    for await (const name of root.keys()) names.push(name);
    // Asked for after that: a page holds its lock before it makes its folder.
    const { held = [] } = await navigator.locks.query();
    const inUse = held.flatMap(({ name = '' }) => (name.startsWith(LOCK) ? [name.slice(LOCK.length)] : []));
    await Promise.all(names.filter((name) => !inUse.includes(name)).map((name) => root.removeEntry(name, { recursive: true })));
    // Another page may have made one meanwhile.
    if (inUse.length === 0 && settings.get('aside') === last) settings.remove('aside');
  } catch {
    // A browser that gives out this place no more has nothing in it either.
  }
}

// ----------------------------------------------------------------- in pieces

/**
 * So many bytes of a stream come at a time. What Safari gets in one piece, it also hands over in one, and a white picture is a
 * thousand times as large as what is stored of it.
 */
const PIECE = 16_384;

/** All of these bytes as a stream, with moments for the page in between. The stream of a file would first take room in that store. */
export function inParts(all: Uint8Array[]): ReadableStream<Uint8Array<ArrayBuffer>> {
  const pieces = piecesOf(all);
  return new ReadableStream({
    async pull(out) {
      await breathe();
      const { value } = pieces.next();
      if (value) out.enqueue(value);
      else out.close();
    },
  });
}

/** Full ones, however small the parts are: a PNG can be in a hundred thousand of them. */
function* piecesOf(all: Uint8Array[]): Generator<Uint8Array<ArrayBuffer>, undefined> {
  let piece = new Uint8Array(PIECE);
  let filled = 0;
  for (const bytes of all) {
    for (let at = 0; at < bytes.length;) {
      const part = bytes.subarray(at, at + PIECE - filled);
      piece.set(part, filled);
      at += part.length;
      filled += part.length;
      if (filled < PIECE) continue;
      yield piece;
      piece = new Uint8Array(PIECE);
      filled = 0;
    }
  }
  if (filled > 0) yield piece.subarray(0, filled);
}
