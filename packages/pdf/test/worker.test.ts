import type { PDFDocumentLoadingTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { beforeEach, expect, test, vi } from 'vitest';
import { decodersFor, startWorker, type FreeWorker } from '../src/worker.ts';

const file = (...dictionaries: string[]) => new TextEncoder().encode(dictionaries.map((dictionary) => `<< /Type /XObject ${dictionary} >>\nstream\n`).join(''));

test.each([
  ['a photo', ['/Filter /DCTDecode'], []],
  ['a JPEG 2000', ['/Filter /FlateDecode', '/Filter/JPXDecode/Width 5'], ['openjpeg.wasm']],
  ['a fax, packed twice', ['/Filter [ /FlateDecode /CCITTFaxDecode ]'], ['jbig2.wasm']],
  ['both kinds of scans', ['/Filter /JBIG2Decode', '/Filter /CCITTFaxDecode', '/Filter /JPXDecode'], ['jbig2.wasm', 'openjpeg.wasm']],
  ['a name that is cut off by the end of the file', ['/Filter /JPXDec'], []],
])('the decoders for %s', (_, dictionaries, decoders) => {
  expect([...decodersFor(file(...dictionaries))]).toEqual(decoders);
});

/** Stands for a worker in which pdf.js runs. */
class StandInWorker extends EventTarget {
  isOver = false;
  readonly told: { lang?: string }[] = [];
  constructor() {
    super();
    workers.push(this);
    queueMicrotask(() => this.say({}));
  }
  say(data: object) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
  postMessage(message: object) {
    this.told.push(message);
  }
  terminate() {
    this.isOver = true;
  }
}
const workers: StandInWorker[] = [];
/** A document that is closed as soon as `over` is. */
const open = (over: Promise<void> = Promise.resolve()) => ({ destroy: () => over }) as PDFDocumentLoadingTask;

beforeEach(() => {
  workers.length = 0;
  vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
  vi.stubGlobal('fetch', async () => new Response('', { headers: { 'Content-Type': 'application/wasm' } }));
  vi.stubGlobal('Worker', StandInWorker);
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

test('a worker goes from document to document, and after the eighth a new one begins', async () => {
  let free: FreeWorker | null = null;
  for (let number = 1; number <= 9; number++) {
    const { leave } = await startWorker(null, undefined, 'en', free);
    free = await leave(open());
  }
  expect(workers.map(({ isOver }) => isOver)).toEqual([true, false]);
});

test('each document has the language that it was opened in, and hears nothing of what is about another', async () => {
  const first = await startWorker(null, undefined, 'ja');
  workers[0]!.say({ lost: true });
  const second = await startWorker(null, undefined, 'zh', await first.leave(open()));
  expect([first.heard, second.heard]).toEqual([['loss'], []]);
  workers[0]!.say({ lost: true });
  expect([first.heard, second.heard]).toEqual([['loss'], ['loss']]);
  expect(workers).toHaveLength(1);
  expect(workers[0]!.told.flatMap(({ lang }) => lang ?? [])).toEqual(['ja', 'zh']);
});

test('nobody waits long for a worker that is busy, and it ends once it is done', async () => {
  const { leave } = await startWorker(null, undefined, 'en');
  vi.useFakeTimers();
  let stop = () => {};
  const left = leave(open(new Promise((resolve) => (stop = resolve))));
  await vi.advanceTimersByTimeAsync(100);
  expect(await left).toBeNull();
  expect(workers[0]!.isOver).toBe(false);
  stop();
  await vi.advanceTimersByTimeAsync(0);
  expect(workers[0]!.isOver).toBe(true);
});

test('a worker that was meant for somebody who has left ends', async () => {
  const { leave } = await startWorker(null, undefined, 'en');
  await expect(startWorker(null, AbortSignal.abort(), 'en', await leave(open()))).rejects.toThrow();
  expect(workers.map(({ isOver }) => isOver)).toEqual([true]);
});
