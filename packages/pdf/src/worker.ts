import { LoadError, loadOnce, toolAssetUrl, untilHere } from '@jackofsome/kit';
import type { PDFDocumentLoadingTask, PDFWorker } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { REFUSING } from './endless.ts';
import { tellLanguages, tellUnknown } from './letters.ts';
import { loadPdfjs } from './pdfjs.ts';
import { wereNeeded } from './standIns.ts';
import standInsUrl from './standIns.worker.ts?worker&url';
import { areCounted, markUnnamed } from './unnamed.ts';
import { listen, LOST } from './whole.ts';

/** Files of the site by their address. Null is one that has to be done without. */
type Files = Record<string, ArrayBuffer | null>;
/** What the page and its worker tell each other, beside the messages of pdf.js. */
type FromPage = { atOnce: Files; lang: string } | { file: number; bytes: ArrayBuffer | null };
type FromWorker = { file: number; url: string } | { lost: true };

/** Where pdf.js finds the files that only some documents need. */
export const folders = () => ({
  cMapUrl: toolAssetUrl('pdf', 'cmaps/'),
  standardFontDataUrl: toolAssetUrl('pdf', 'standard_fonts/'),
  wasmUrl: toolAssetUrl('pdf', 'wasm/'),
  iccUrl: toolAssetUrl('pdf', 'iccs/'),
});

/**
 * Runs in the worker, ahead of pdf.js. If a file of the site does not arrive, pdf.js leaves out the letters or the picture
 * that needed it, for as long as the document is open, and tells nobody. So it is made to ask the page, which answers
 * once it has the file. This goes to the worker as text, so it can use nothing from outside.
 */
function askThePage(): void {
  const asked = new Map<number, (bytes: ArrayBuffer | null) => void>();
  let atOnce: Files = {};
  self.addEventListener('message', ({ data }: MessageEvent<FromPage>) => {
    if ('atOnce' in data) atOnce = data.atOnce;
    if (!('file' in data)) return;
    asked.get(data.file)?.(data.bytes);
    asked.delete(data.file);
  });
  let last = 0;
  self.fetch = (url) =>
    new Promise((resolve) => {
      asked.set(++last, (bytes) => resolve({ ok: bytes !== null, bytes: async () => new Uint8Array(bytes!) } as Response));
      self.postMessage({ file: last, url });
    });
  // What has to do with colours it wants at once, and nothing in the worker can wait like that for the page.
  self.XMLHttpRequest = class {
    response: ArrayBuffer | null = null;
    open(_: string, url: string) {
      this.response = atOnce[url] ?? null;
    }
    send() {}
  } as unknown as typeof XMLHttpRequest;
}

/** Runs there as well. What pdf.js leaves out of a page, it says only in the console. So this tells the page of it. */
function tellOfLosses(lost: RegExp): void {
  const { warn } = console;
  const hear = (message: unknown) => {
    if (lost.test(String(message))) self.postMessage({ lost: true } satisfies FromWorker);
  };
  console.warn = (message: unknown) => {
    hear(message);
    warn(message);
  };
  // It is made to say these only for this. In the console they would be too many.
  console.info = hear;
}

const tried = new Set<string>();
/** A file of the site. It is kept: the next document needs the same ones, and the connection may be gone by then. */
const siteFile = loadOnce(async (url: string): Promise<ArrayBuffer> => {
  // The last time something else may have come in its place, and the browser may have kept that.
  const cache = tried.has(url) ? 'reload' : 'default';
  tried.add(url);
  const response = await fetch(url, { cache });
  if (!response.ok || response.headers.get('Content-Type')?.startsWith('text/html')) throw new Error(`${url} did not arrive`);
  return response.arrayBuffer();
});

/** The same, or null if the site answers and just this file never comes. Some networks let no WebAssembly through. */
const siteFileOrNone = (url: string) =>
  siteFile(url).catch((error: unknown) => {
    if (error instanceof LoadError && error.reason === 'failed') return null;
    throw error;
  });

/** What pdf.js has asked for. */
async function fileFor(url: string): Promise<ArrayBuffer | null> {
  if (!url.endsWith('.wasm')) return siteFile(url);
  // Some browsers run no WebAssembly either.
  const program = typeof WebAssembly === 'undefined' ? null : await siteFileOrNone(url);
  // pdf.js then takes a script that does the same, and gets that by itself. So the browser has to have it by then.
  if (!program) await siteFile(url.replace('.wasm', '_nowasm_fallback.js'));
  return program;
}

/** What every worker starts with, and pdf.js for the page. Once this is here, further documents need nothing more to open. */
const start = loadOnce(async (_: void) => {
  const { wasmUrl, iccUrl } = folders();
  const colours = [`${wasmUrl}qcms_bg.wasm`, `${iccUrl}CGATS001Compat-v2-micro.icc`];
  const [pdfjs, standIns, script, ...files] = await Promise.all([
    loadPdfjs(), wereNeeded ? siteFile(standInsUrl) : '', siteFile(workerUrl), ...colours.map(siteFileOrNone),
  ]);
  // The worker is what reads a stranger's file. Started from a script made in the page, it is under the page's policy.
  const before = `(${askThePage})();\n(${tellOfLosses})(${LOST});\n`;
  // What reads the fonts and the pictures, pdf.js keeps to itself. Only the same script can reach it.
  // The order of these does not matter: each of them changes something else of a font.
  const after = `\n(${tellLanguages})(PartialEvaluator);\n(${markUnnamed})(PartialEvaluator, IdentityToUnicodeMap, ${areCounted});\n(${tellUnknown})(PartialEvaluator);\n${REFUSING}`;
  const address = URL.createObjectURL(new Blob([standIns, before, script, after], { type: 'text/javascript' }));
  return { pdfjs, address, atOnce: Object.fromEntries(colours.map((url, index) => [url, files[index]!])) };
});

/** The only two of the standard fonts that pdf.js asks for by itself. Forms draw their ticks with them. */
const SIGNS = ['FoxitDingbats.pfb', 'FoxitSymbol.pfb'];

/** What starts a name in a PDF. */
const SLASH = '/'.charCodeAt(0);
/** Pictures packed in these ways take a decoder, which is a file of its own. */
const DECODERS = { JPXDecode: 'openjpeg.wasm', JBIG2Decode: 'jbig2.wasm', CCITTFaxDecode: 'jbig2.wasm' };

/** The decoders that a file will need. What says how a picture is packed is never packed itself. */
export function decodersFor(bytes: Uint8Array): Set<string> {
  const needed = new Set<string>();
  const names = Object.entries(DECODERS).map(([name, decoder]) => ({ codes: new TextEncoder().encode(name), decoder }));
  for (let slash = bytes.indexOf(SLASH); slash >= 0; slash = bytes.indexOf(SLASH, slash + 1)) {
    for (const { codes, decoder } of names) {
      if (codes.every((code, index) => bytes[slash + 1 + index] === code)) needed.add(decoder);
    }
  }
  return needed;
}

export interface OwnWorker {
  worker: PDFWorker;
  /** What is heard from it. See `listen`. */
  heard: ReturnType<typeof listen>;
  /** Closes the document, and ends the worker with it. */
  end: (task: PDFDocumentLoadingTask) => Promise<void>;
}

/**
 * A worker for one document. If its files are not here yet, this waits for them, as the document does later for its own.
 * Once whoever wants to have it open has left, nothing is waited for any more. Null stands for a document that has been
 * open before: what it needs was asked for then, and to look through a large one takes a while.
 */
export async function startWorker(bytes: Uint8Array | null, givenUp?: AbortSignal): Promise<OwnWorker> {
  const { pdfjs, address, atOnce } = await untilHere(() => start(), givenUp);
  if (bytes) {
    // Ahead of time: by the time a page that needs them is looked at, or the file is saved, the connection may be gone.
    const { standardFontDataUrl, wasmUrl } = folders();
    const ahead = [...SIGNS.map((name) => standardFontDataUrl + name), ...[...decodersFor(bytes)].map((name) => wasmUrl + name)];
    for (const url of ahead) fileFor(url).catch(() => {});
  }

  const port = new Worker(address, { type: 'module' });
  const tell = (message: FromPage) => port.postMessage(message);
  // While the document is open, a letter stays the same, and what is saved is what was seen. So this does not change with the site.
  tell({ atOnce, lang: document.documentElement.lang });
  // pdf.js speaks up as soon as it runs. If it cannot, it has nobody listen for that in a worker that it did not start.
  await new Promise<void>((resolve, reject) => {
    port.addEventListener('message', () => resolve(), { once: true });
    port.addEventListener('error', ({ message }) => reject(new Error(message || 'The worker of pdf.js does not run')), { once: true });
  }).catch((error: unknown) => {
    port.terminate();
    throw error;
  });

  const closing = new AbortController();
  if (givenUp?.aborted) closing.abort();
  givenUp?.addEventListener('abort', () => closing.abort());
  port.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
    if (!('file' in data)) return;
    const { file, url } = data;
    // pdf.js does not close a document before each of its questions has an answer.
    untilHere(() => fileFor(url), closing.signal).then((bytes) => tell({ file, bytes }), () => tell({ file, bytes: null }));
  });
  const heard = listen(port);
  // It says nearly everything for `tellOfLosses` only: `info()` of pdf.js reaches no console.
  const worker = pdfjs.PDFWorker.create({ port, verbosity: pdfjs.VerbosityLevel.INFOS });
  return {
    worker,
    heard,
    async end(task) {
      closing.abort();
      try {
        await task.destroy();
      } finally {
        worker.destroy();
        port.terminate();
      }
    },
  };
}
