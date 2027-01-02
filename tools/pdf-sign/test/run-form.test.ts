import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { Worker as Thread } from 'node:worker_threads';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { afterEach, expect, test, vi } from 'vitest';
import { scriptedForm, type ScriptedField } from '../../../packages/e2e/src/samples/scriptedForm.ts';
import { openPdf } from '../src/engine/open.ts';
import { NoAnswerError, startForm } from '../src/engine/run-form.ts';

const PROGRAMS = new URL('../../../node_modules/pdfjs-dist/wasm/', import.meta.url).href;
const { assets, threads } = vi.hoisted(() => ({ assets: { folder: '' }, threads: [] as { isOver: Promise<unknown> }[] }));
assets.folder = PROGRAMS;
vi.mock('@jackofsome/kit', async (original) => ({ ...(await original<object>()), toolAssetUrl: () => assets.folder }));
vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
// The worker itself is not fetched here.
vi.stubGlobal('fetch', async (url: string) => new Response(url.startsWith('file:') ? new Uint8Array(await readFile(new URL(url))) : ''));

/** The worker of the page, in a thread of Node. */
class InThread {
  onmessage?: (event: { data: unknown }) => void;
  onerror?: (event: { message: string }) => void;
  thread = new Thread(`
    const { parentPort } = require('node:worker_threads');
    Object.assign(globalThis, { self: globalThis, postMessage: (message) => parentPort.postMessage(message) });
    const ready = import(${JSON.stringify(new URL('../src/engine/form-scripts.worker.ts', import.meta.url).href)});
    parentPort.on('message', (data) => ready.then(() => onmessage({ data })));
  `, { eval: true });
  constructor() {
    threads.push({ isOver: once(this.thread, 'exit') });
    this.thread.on('message', (data) => this.onmessage?.({ data }));
    this.thread.on('error', ({ message }) => this.onerror?.({ message }));
  }
  postMessage(message: unknown) {
    this.thread.postMessage(message);
  }
  terminate() {
    void this.thread.terminate();
  }
}
afterEach(() => {
  vi.useRealTimers();
  vi.stubGlobal('Worker', undefined);
});

const start = async (fields: Record<string, ScriptedField>, document?: string) => {
  const { bytes, name } = scriptedForm('form.pdf', fields, { document });
  const pdf = await openPdf(new File([new Uint8Array(bytes)], name));
  // Not before that, or pdf.js would want one too.
  vi.stubGlobal('Worker', InThread);
  return { pdf, running: await startForm(pdf, 'en') };
};

test('the scripts of a form run in a worker, for as long as the form is open', async () => {
  const { pdf, running } = await start({ a: {}, twice: { isLocked: true, scripts: { C: 'event.value = 2 * getField("a").value;' } } });
  const ask = (value: string) => running.ask({ values: new Map(), deeds: [{ id: pdf.widgets[0]!.id, value }] });
  expect((await ask('4')).said.get('twice')).toEqual({ value: '8' });
  expect((await ask('5')).said.get('twice')).toEqual({ value: '10' });
  running.close();
  await threads.at(-1)!.isOver;
});

test('a script that never ends is ended, and nothing else waits for it', async () => {
  const { pdf, running } = await start({ a: {}, twice: { isLocked: true, scripts: { C: 'for (;;);' } } });
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const asked = running.ask({ values: new Map(), deeds: [{ id: pdf.widgets[0]!.id, value: '4' }] });
  const failed = expect(asked).rejects.toThrow(NoAnswerError);
  await vi.advanceTimersByTimeAsync(10_000);
  await failed;
  await threads.at(-1)!.isOver;
});
