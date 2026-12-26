import { loadOnce, readBytes, underPagePolicy, untilHere } from '@jackofsome/kit';
import wasmUrl from 'libheif-js/libheif-wasm/libheif.wasm?url';
import type { Message, Reply } from './heic.worker.ts';
import workerUrl from './heic.worker.ts?worker&url';

/** How long the worker is kept after its last file. Letting it go also frees the memory libheif grew into. */
const IDLE = 20_000;

let worker: Worker | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let lastId = 0;
const waiting = new Map<number, { resolve: (bitmap: ImageBitmap) => void; reject: (error: unknown) => void }>();

/** The worker, once it has its script and libheif's program. A `LoadError` says that one of them did not arrive. */
export const loadDecoder = loadOnce<void, Worker>(start);
/** One of them did not come the last time. The browser may have kept what came in its place. */
let doubtful = false;

async function start(): Promise<Worker> {
  const cache = doubtful ? 'reload' : 'default';
  doubtful = true;
  // Before there is a worker, and not beside it. If the program did not come, the worker would have to be ended, and to
  // do that while its script is still on the way can crash Safari, together with the page.
  const program = await fetchProgram(cache);
  // The worker fetches its script by itself, and takes what the browser has kept.
  if (cache === 'reload') await fetch(workerUrl, { cache }).then((response) => response.blob());
  // The worker is what reads a stranger's file, so the page's policy has to hold there too.
  const created = new Worker(underPagePolicy(workerUrl), { type: 'module' });
  try {
    await running(created);
  } catch (error) {
    created.terminate();
    throw error;
  }
  created.postMessage(program satisfies Message, [program]);
  created.onmessage = ({ data }: MessageEvent<Reply>) => {
    const request = waiting.get(data.id);
    if ('error' in data) request?.reject(new Error(data.error));
    else if (request) request.resolve(data.bitmap);
    else data.bitmap.close();
  };
  created.onerror = (event) => {
    for (const request of waiting.values()) request.reject(new Error(event.message || 'The HEIC decoder broke'));
    stop();
  };
  worker = created;
  doubtful = false;
  rest();
  return created;
}

async function fetchProgram(cache: RequestCache): Promise<ArrayBuffer> {
  const response = await fetch(wasmUrl, { cache });
  const program = await response.arrayBuffer();
  // The host may send the home page for a file that it no longer has. A program starts with these four bytes.
  if (!response.ok || new DataView(program).getUint32(0) !== 0x0061736d) throw new Error('libheif did not arrive');
  return program;
}

/** Resolves when the script of a worker runs. If it does not arrive, the browser says only that something went wrong. */
function running(created: Worker): Promise<void> {
  return new Promise((resolve, reject) => {
    created.onmessage = () => resolve();
    created.onerror = (event) => reject(new Error(event.message || 'The script of the HEIC decoder did not arrive'));
  });
}

function stop(): void {
  worker?.terminate();
  worker = null;
  loadDecoder.forget();
}

/** Lets the worker go after a while, if there is nothing left for it to do. */
function rest(): void {
  clearTimeout(idle);
  if (worker && waiting.size === 0) idle = setTimeout(stop, IDLE);
}

/**
 * Decodes a HEIC file with libheif. In a worker, so that a large photo does not freeze the page.
 * If the decoder is not here, that says nothing about the file: see `openImage` for what happens then.
 */
export async function decodeHeic(file: Blob, givenUp?: AbortSignal): Promise<ImageBitmap> {
  const { buffer: bytes } = await readBytes(file);
  clearTimeout(idle);
  const id = ++lastId;
  try {
    return await new Promise<ImageBitmap>((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      const decoder = givenUp ? untilHere(loadDecoder, givenUp) : loadDecoder();
      decoder.then((worker) => worker.postMessage({ id, bytes } satisfies Message, [bytes])).catch(reject);
    });
  } finally {
    waiting.delete(id);
    rest();
  }
}
