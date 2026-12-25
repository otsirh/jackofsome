import { underPagePolicy } from '@jackofsome/kit';
import wasmUrl from 'libheif-js/libheif-wasm/libheif.wasm?url';
import type { Reply, Request } from './heic.worker.ts';
import workerUrl from './heic.worker.ts?worker&url';

/** How long the worker is kept after its last file. Letting it go also frees the memory libheif grew into. */
const IDLE = 20_000;

let worker: Worker | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let lastId = 0;
const waiting = new Map<number, { resolve: (bitmap: ImageBitmap) => void; reject: (error: Error) => void }>();

function start(): Worker {
  // The worker is what reads a stranger's file, so the page's policy has to hold there too.
  const created = new Worker(underPagePolicy(workerUrl), { type: 'module' });
  created.onmessage = ({ data }: MessageEvent<Reply>) => {
    const request = waiting.get(data.id);
    if ('error' in data) request?.reject(new Error(data.error));
    else if (request) request.resolve(data.bitmap);
    else data.bitmap.close();
  };
  // The worker itself broke, for example because its script could not be fetched.
  created.onerror = (event) => {
    for (const request of waiting.values()) request.reject(new Error(event.message || 'The HEIC decoder could not start'));
    stop();
  };
  return created;
}

function stop(): void {
  worker?.terminate();
  worker = null;
}

/** Decodes a HEIC file with libheif. In a worker, so that a large photo does not freeze the page. */
export async function decodeHeic(file: Blob): Promise<ImageBitmap> {
  const bytes = await file.arrayBuffer();
  clearTimeout(idle);
  worker ??= start();
  const id = ++lastId;
  try {
    return await new Promise<ImageBitmap>((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      worker!.postMessage({ id, bytes, wasm: new URL(wasmUrl, document.baseURI).href } satisfies Request, [bytes]);
    });
  } finally {
    waiting.delete(id);
    if (waiting.size === 0) idle = setTimeout(stop, IDLE);
  }
}
