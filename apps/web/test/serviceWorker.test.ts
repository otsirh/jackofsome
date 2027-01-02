/** What the workers do in a browser is tested in one (e2e/). Here is what cannot be waited for there, and what never gets there. */
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContext, Script } from 'node:vm';
import { afterEach, expect, test, vi } from 'vitest';
import { serviceWorker, workerFrom } from '../vite-plugins.ts';

type Listeners = Map<string, (event: object) => void>;

/** Starts a worker with what it finds in a browser. Returns what it listens to. */
function start(code: string, { self, ...globals }: { self: object; [name: string]: unknown }): Listeners {
  const listeners: Listeners = new Map();
  const addEventListener = (event: string, listener: (event: object) => void) => listeners.set(event, listener);
  new Script(code).runInContext(createContext({ self: { addEventListener, ...self }, ...globals }));
  return listeners;
}

const digest = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest();
const checksum = (text: string) => digest(text).toString('base64').slice(0, 16);

const location = { href: 'https://site.test/service-worker.js' };
/** The worker as the build writes it, for a site of two files. */
const withVersion = async () => {
  const version = { name: 'new', files: { 'assets/a.js': [checksum('kept'), 'all'] }, pages: { '': 'the kept page' }, headers: {} };
  return `const VERSION = ${JSON.stringify(version)};\n${await workerFrom('service-worker.ts')}`;
};

/** What the worker has put into its store since the test began. */
let stored: string[] = [];

/** What a page has after so many seconds if it asks the worker for something, with a network and a store that behave like this. */
async function ask(name: string, seconds: number, network: (request: object, options?: object) => Promise<Response>, store: () => Promise<string>): Promise<string> {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  const listeners = start(await withVersion(), {
    self: { location, clients: { matchAll: async () => [] } },
    caches: {
      keys: async () => ['jackofsome-files'],
      match: () => store().then((text) => new Response(text, { headers: { 'X-Checksum': checksum(text) } })),
      open: async () => ({ put: async (address: string, answer: Response) => void stored.push(`${address}: ${await answer.text()}`) }),
    },
    fetch: network,
    crypto: { subtle: { digest: async (_: string, bytes: ArrayBuffer) => digest(new Uint8Array(bytes)) } },
    btoa, Response, setTimeout, Uint8Array, URL,
  });
  let has = 'nothing yet';
  listeners.get('fetch')!({
    request: { method: 'GET', mode: name ? 'cors' : 'navigate', url: `https://site.test/${name}` },
    waitUntil: () => {},
    respondWith: (answer: Promise<Response>) =>
      answer.then(async (response) => (has = response.type === 'error' ? 'an error' : await response.text()), () => (has = 'an error')),
  });
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  // Reading an answer takes a few turns more.
  for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setImmediate(resolve));
  return has;
}

afterEach(() => {
  vi.useRealTimers();
  stored = [];
});

const never = () => new Promise<never>(() => {});
const noConnection = () => Promise.reject(new TypeError('Failed to fetch'));
const site = async () => new Response('from the site');
const slowly = (text: string) => () => new Promise<string>((resolve) => setTimeout(resolve, 15_000, text));

test('a page gets an answer in the end, even if nothing that the worker asks ever answers', async () => {
  // No browser puts a newer worker in the place of one that leaves a page waiting.
  expect(await ask('', 59, never, never)).toBe('nothing yet');
  expect(await ask('', 61, never, never)).toBe('an error');
});

test('a store that never answers keeps nobody from the site', async () => {
  expect(await ask('', 0, site, never)).toBe('from the site');
  expect(await ask('assets/a.js', 4, site, never)).toBe('from the site');
});

test('a browser that lets nobody change how a page is asked for gets it from the site as well', async () => {
  const strict = (_: object, options?: object) => (options ? Promise.reject(new TypeError('Not like this')) : site());
  expect(await ask('', 0, strict, async () => 'the kept page')).toBe('from the site');
});

test('a slow store is waited for if there is no connection', async () => {
  expect(await ask('', 16, noConnection, slowly('the kept page'))).toBe('the kept page');
  expect(await ask('assets/a.js', 16, noConnection, slowly('kept'))).toBe('kept');
});

test('what is damaged in the store comes from the site again, and only what the build has listed gets in there', async () => {
  const damaged = async () => 'damaged';
  expect(await ask('assets/a.js', 0, site, damaged)).toBe('from the site');
  expect(stored).toEqual([]);
  expect(await ask('assets/a.js', 0, async () => new Response('kept'), damaged)).toBe('kept');
  expect(stored).toEqual(['https://site.test/assets/a.js: kept']);
});

test('all but the pages and what they are made of goes past the worker', async () => {
  const listeners = start(await withVersion(), { self: { location }, URL });
  for (const [method, mode, url] of [
    // How a page finds out whether there is a new version. Only the site knows that, and no store. See `whyMissing` in the kit.
    ['GET', 'cors', 'https://site.test/'],
    ['POST', 'navigate', 'https://site.test/'],
    ['GET', 'navigate', 'https://site.test/licenses.txt'],
    ['GET', 'no-cors', 'https://site.test/favicon.ico'],
    ['GET', 'cors', 'https://elsewhere.test/assets/a.js'],
    ['GET', 'cors', 'blob:https://site.test/6e6f7468-696e-6720-746f-207365652068'],
  ]) {
    const touched = vi.fn();
    listeners.get('fetch')!({ request: { method, mode, url }, respondWith: touched, waitUntil: touched });
    expect(touched, url).not.toHaveBeenCalled();
  }
});

test('what an older version has left stays as long as a page is open, and until this version is here as a whole', async () => {
  const visit = async (open: number, pages: string[]) => {
    const files = new Set(['assets/a.js', 'assets/older.js']);
    const stores = new Set(['jackofsome-files', 'jackofsome-pages-older', 'jackofsome-of-another-kind', 'of-somebody-else', 'jackofsome-pages-new']);
    const work: Promise<unknown>[] = [];
    const listeners = start(await withVersion(), {
      self: { location, clients: { matchAll: async () => Array(open) } },
      caches: {
        match: async (address: string, { cacheName }: { cacheName: string }) => (cacheName === 'jackofsome-pages-new' && pages.includes(address)) || undefined,
        keys: async () => [...stores],
        delete: async (name: string) => stores.delete(name),
        open: async () => ({
          keys: async () => [...files].map((name) => ({ url: `https://site.test/${name}` })),
          delete: async (address: string) => files.delete(address.replace('https://site.test/', '')),
        }),
      },
      fetch: site, setTimeout, URL, Response,
    });
    listeners.get('fetch')!({ request: { method: 'GET', mode: 'navigate', url: 'https://site.test/' }, respondWith: () => {}, waitUntil: (done: Promise<unknown>) => work.push(done) });
    await Promise.all(work);
    return [...files, ...stores];
  };
  // The home page is the last thing that is stored.
  const [whole, notYet] = [['https://site.test/json', 'https://site.test/'], ['https://site.test/json']];
  expect(await visit(1, whole)).toHaveLength(7);
  expect(await visit(0, notYet)).toHaveLength(7);
  expect(await visit(0, whole)).toEqual(['assets/a.js', 'jackofsome-files', 'of-somebody-else', 'jackofsome-pages-new']);
});

/** All that is stored once a page has said its language. A browser may forget some of it while the rest is on its way. */
async function fetchAhead({ forgets = false, waiting = null as object | null } = {}): Promise<string[]> {
  const kept = new Map<string, Set<string>>();
  const listeners = start(await withVersion(), {
    self: { location, registration: { waiting } },
    caches: {
      match: async (address: string, { cacheName }: { cacheName: string }) => kept.get(cacheName)?.has(address) || undefined,
      open: async (name: string) => {
        const addresses = kept.get(name) ?? new Set();
        kept.set(name, addresses);
        return {
          keys: async () => [...addresses].map((url) => ({ url })),
          put: async (address: string) => {
            if (!forgets || !address.includes('assets/')) addresses.add(address);
          },
        };
      },
    },
    fetch: async () => new Response('kept'),
    crypto: { subtle: { digest: async (_: string, bytes: ArrayBuffer) => digest(new Uint8Array(bytes)) } },
    AbortSignal, btoa, Response, setTimeout, TextEncoder, Uint8Array, URL,
  });
  let work: Promise<unknown> | undefined;
  listeners.get('message')!({ data: 'en', waitUntil: (promise: Promise<unknown>) => (work = promise) });
  await work;
  return [...kept].flatMap(([name, addresses]) => [...addresses].map((address) => `${name} ${address}`));
}

test('a version is whole only when all of its files are really there, and until then no page of it is stored', async () => {
  expect(await fetchAhead()).toEqual(['jackofsome-files https://site.test/assets/a.js', 'jackofsome-pages-new https://site.test/']);
  expect(await fetchAhead({ forgets: true })).toEqual([]);
});

test('a worker stops fetching as soon as there is a newer one, which cannot take over before', async () => {
  expect(await fetchAhead({ waiting: {} })).toEqual([]);
});

/** What a browser does with the worker that takes the place of another one, step by step. */
async function replace(code: string): Promise<string[]> {
  const done: string[] = [];
  const listeners = start(code, {
    self: { skipWaiting: async () => void done.push('does not wait'), registration: { unregister: async () => void done.push('unregistered') } },
    caches: { keys: async () => ['jackofsome-files', 'of-somebody-else', 'jackofsome-pages-1'], delete: async (name: string) => void done.push(`deleted ${name}`) },
  });
  // Nor does it answer for a page. That may be just what was wrong with the one before.
  expect([...listeners.keys()]).toEqual(['install', 'activate']);
  let work: Promise<unknown> | undefined;
  listeners.get('install')!({});
  listeners.get('activate')!({ waitUntil: (promise: Promise<unknown>) => (work = promise) });
  await work;
  return done;
}
const GONE = ['does not wait', 'unregistered', 'deleted jackofsome-files', 'deleted jackofsome-pages-1'];

test('what a page asks for goes before what is fetched ahead, for as long as anybody waits for it', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  const asked: string[] = [];
  let arrive!: (answer: Response) => void;
  const listeners = start(await withVersion(), {
    self: { location, registration: { waiting: null } },
    caches: { match: async () => undefined, open: async () => ({ keys: async () => [], put: async () => {} }) },
    fetch: (what: string | { url: string }) => {
      asked.push(typeof what === 'string' ? what : what.url);
      return typeof what === 'string' ? site() : new Promise<Response>((resolve) => (arrive = resolve));
    },
    crypto: { subtle: { digest: async (_: string, bytes: ArrayBuffer) => digest(new Uint8Array(bytes)) } },
    AbortSignal, btoa, Response, setTimeout, TextEncoder, Uint8Array, URL,
  });
  const waitUntil = () => {};
  const [forPage, ahead] = ['https://site.test/tool-assets/tool.js', 'https://site.test/assets/a.js'];
  const ask = () => listeners.get('fetch')!({ request: { method: 'GET', mode: 'cors', url: forPage }, respondWith: () => {}, waitUntil });
  ask();
  await vi.advanceTimersByTimeAsync(0);
  listeners.get('message')!({ data: 'en', waitUntil });
  await vi.advanceTimersByTimeAsync(2900);
  expect(asked).toEqual([forPage]);
  arrive(await site());
  await vi.advanceTimersByTimeAsync(0);
  expect(asked.slice(0, 2)).toEqual([forPage, ahead]);

  // One that never comes does not hold up the rest for good.
  asked.length = 0;
  ask();
  await vi.advanceTimersByTimeAsync(0);
  listeners.get('message')!({ data: 'en', waitUntil });
  await vi.advanceTimersByTimeAsync(3000);
  expect(asked.slice(0, 2)).toEqual([forPage, ahead]);
});

test('in development the worker that a build has left behind is given one that takes itself away', async () => {
  const headers = new Map<string, string>();
  let code = '';
  const response = { setHeader: (name: string, value: string) => headers.set(name, value), end: (text: string) => (code = text) };
  const routes = new Map<string, (request: object, answer: typeof response) => Promise<void>>();
  const { config, configureServer } = serviceWorker() as unknown as Hooks;
  configureServer({ middlewares: { use: (path, handler) => routes.set(path, handler as never) } });
  await routes.get('/service-worker.js')!({}, response);
  expect(headers.get('Content-Type')).toBe('text/javascript');
  expect(await replace(code)).toEqual(GONE);
  // And no page starts a new one.
  expect(config({}, { command: 'serve' }).define).toEqual({ 'import.meta.env.KEEPS_SITE': 'false' });
});

test('a build can take the worker away from everybody who has it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'jackofsome-retired-'));
  try {
    const { config, configResolved, writeBundle } = serviceWorker({ retired: true }) as unknown as Hooks;
    expect(config({}, { command: 'build' }).define).toEqual({ 'import.meta.env.KEEPS_SITE': 'false' });
    configResolved({ root: folder, build: { outDir: '.' } });
    await writeBundle.handler({}, {});
    expect(await replace(readFileSync(join(folder, 'service-worker.js'), 'utf8'))).toEqual(GONE);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

/** The parts of the plugin that Vite calls, with as much as they need of what it hands them. */
interface Hooks {
  config: (config: object, about: { command: 'build' | 'serve' }) => { define: object };
  configResolved: (config: { root: string; build: { outDir: string } }) => void;
  configureServer: (server: { middlewares: { use: (path: string, handler: unknown) => void } }) => void;
  writeBundle: { handler: (options: object, bundle: object) => Promise<void> };
}
