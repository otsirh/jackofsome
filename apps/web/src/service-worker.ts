/**
 * Keeps the files of the site in the browser, so that it opens and works without a connection, and so that a page goes
 * on with the files of its own version when there is a new one.
 *
 * It stays in a browser until another one takes its place, also if something is wrong with it. So it follows a few
 * rules, and README says why each of them is there ("Without a connection"):
 *
 * - it never waits to take over from an older one, for nothing at all;
 * - a page comes from the site whenever the site answers, and what is kept here is only for when it does not;
 * - it stores nothing but files of its own version of the site, each of them checked;
 * - no request waits for the store without an end;
 * - whatever it is not sure about, it leaves to the browser.
 *
 * `serviceWorker()` in vite-plugins.ts makes one file out of this one and the list of what is in the build. It is not
 * a module, because not every browser takes one here, so it can neither import nor export anything.
 */

/** What a service worker has and a page has not. TypeScript knows of it only where there are no pages. */
interface LastingEvent extends Event {
  waitUntil(work: Promise<unknown>): void;
}
interface FetchEvent extends LastingEvent {
  readonly request: Request;
  respondWith(answer: Promise<Response>): void;
}
declare const self: {
  readonly location: Location;
  readonly registration: ServiceWorkerRegistration;
  readonly clients: {
    claim(): Promise<void>;
    matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<unknown[]>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: LastingEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: LastingEvent & MessageEvent<string>) => void): void;
};

/** The build puts it in front of this script. */
declare const VERSION: {
  /** Another one as soon as anything in this file is different. */
  name: string;
  /** Every file that a page may ask for: its checksum, and who needs it before asking, `all` or those who read a language. */
  files: Record<string, [checksum: string, ahead?: string]>;
  /** The pages, by their address, as they are in the build. */
  pages: Record<string, string>;
  /** What the host sends along with a page. */
  headers: Record<string, string>;
};

/** The folder of the site. All the addresses in the list begin here. */
const SITE = new URL('./', self.location.href).href;
/** The name of whatever is stored here begins like this, in every version. */
const STORES = 'jackofsome-';
/** The files of every version that is still in use. They are named after what is in them, so none is in the way of another. */
const FILES = `${STORES}files`;
/** The pages have the same names in every version, so each version has a store for them. They are in there once all is here that they need. */
const PAGES_OF = `${STORES}pages-`;
const PAGES = PAGES_OF + VERSION.name;
/** Where the checksum of a file goes that is stored, so that a later version can tell whether it is still what it was. */
const CHECKSUM = 'X-Checksum';
/** How long a person waits for the site before what is kept has to do, and for what is kept before the site is asked. In milliseconds. */
const PATIENCE = 3000;
/** When a store that says nothing counts as one that is not there. */
const LIMIT = 20_000;
/** When a page is given up. See the listener for `fetch`. */
const END = 60_000;

// At once, with the older one still at work and its pages open. Otherwise a person who never closes the last page of the
// site would stay with a broken worker for good. For the older pages nothing changes: see `find`.
self.addEventListener('install', () => void self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { method, mode, url } = event.request;
  if (method !== 'GET' || !url.startsWith(SITE)) return;
  const name = url.slice(SITE.length).replace(/[?#].*/, '');
  if (mode === 'navigate' && Object.hasOwn(VERSION.pages, name)) {
    // A browser looks for a newer worker only once this one has answered, be it with an error. One that never does stays
    // for good. So here the answer comes in the end, whatever may be wrong in the rest of this file.
    event.respondWith(within(END, givePage(name, event.request)).then((page) => page ?? Response.error()));
    event.waitUntil(within(LIMIT, forgetOlder()));
  } else if (/^(tool-)?assets\//.test(name)) {
    event.respondWith(giveFile(name, event));
  }
});

/** A page, as the site has it now. So a new version is there at the next visit, and nothing in here can keep it away. */
async function givePage(name: string, request: Request): Promise<Response> {
  // A browser that opens its windows again after a restart would take the page that it had, whose files may be gone. If
  // it does not let that be changed, it gets the page in its own way.
  const coming = fetch(request, { cache: 'no-cache' }).catch(() => fetch(request));
  const answer = await within(PATIENCE, coming);
  // From 500 on it is the host that is in trouble, and not the site that answers.
  if (answer && answer.status < 500) return answer;
  return (await within(LIMIT, find(name))) ?? coming;
}

/** What the pages are waiting for right now. */
const awaited = new Set<Promise<unknown>>();

/** What a page is made of. It has to be of the same version as the page. Its name says so, which comes from what is in it. */
async function giveFile(name: string, event: FetchEvent): Promise<Response> {
  const kept = find(name);
  const inTime = await within(PATIENCE, kept);
  if (inTime) return inTime;
  const coming = fetch(event.request);
  awaited.add(coming);
  try {
    const answer = await coming;
    event.waitUntil(keep(name, answer.clone()).catch(() => {}));
    return answer;
  } catch (error) {
    // There is no connection, and the store may only have been slow.
    const late = await within(LIMIT, kept);
    if (late) return late;
    throw error;
  } finally {
    awaited.delete(coming);
  }
}

/** The stores with the pages of older versions, the newest first. */
async function olderPages(): Promise<string[]> {
  return (await caches.keys()).filter((name) => name.startsWith(PAGES_OF) && name !== PAGES).reverse();
}

/** A file that is kept, or a page: that of this version if it is here as a whole, and otherwise of the newest one that is. */
async function find(name: string): Promise<Response | undefined> {
  const stores = Object.hasOwn(VERSION.pages, name) ? [PAGES, ...(await olderPages())] : [FILES];
  for (const cacheName of stores) {
    const kept = await caches.match(SITE + name, { cacheName });
    // What is not right any more counts as missing, and is fetched again. Otherwise the site would stay broken in this
    // browser, however often it is reloaded. Only of older versions there is no list here.
    const right = VERSION.files[name]?.[0] ?? kept?.headers.get(CHECKSUM);
    if (kept && right === (await checksum(await kept.clone().arrayBuffer()))) return kept;
  }
}

/**
 * Stores a file, if it is the one that the build has listed under this name, to the last byte. Nothing else gets in this
 * way: not the home page in place of a script, no half of a file, and nothing of what the person works on.
 */
async function keep(name: string, answer: Response): Promise<boolean> {
  const bytes = await answer.arrayBuffer();
  const found = await checksum(bytes);
  if (!Object.hasOwn(VERSION.files, name) || VERSION.files[name]![0] !== found) return false;
  await store(FILES, name, bytes, answer.headers, found);
  return true;
}

async function store(cacheName: string, name: string, bytes: ArrayBuffer, headers: HeadersInit, sum: string): Promise<void> {
  const response = new Response(bytes, { headers });
  response.headers.set(CHECKSUM, sum);
  await (await caches.open(cacheName)).put(SITE + name, response);
}

/** The names of the files that are kept. */
const namesKept = async () => (await (await caches.open(FILES)).keys()).map(({ url }) => url.slice(SITE.length));

/** As the build counts it. It is there to find mistakes, and the first 96 bits are enough for that. */
async function checksum(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return btoa(String.fromCharCode(...digest)).slice(0, 16);
}

/** One after another, also when several pages ask at the same time. */
let fetching = Promise.resolve();
// A page says in which language it is, once it has all that it needs itself. See keepSite.ts.
self.addEventListener('message', (event) => {
  fetching = fetching.then(() => fetchAhead(event.data)).catch(() => {});
  event.waitUntil(fetching);
});

/** Fetches what is missing for the whole site to work in this language. If it is cut short, the next visit goes on from there. */
async function fetchAhead(language: string): Promise<void> {
  for (const name of await findMissing(language)) {
    // A page that is waiting for something goes first.
    await within(PATIENCE, Promise.allSettled(awaited));
    // A newer worker can only take over when this one has nothing left to do.
    if (self.registration.waiting) return;
    // By now there may be a newer version, or a network that answers everything with a page of its own. The second time
    // is for a browser that has kept such an answer.
    if (!(await keep(name, await load(name, 'default'))) && !(await keep(name, await load(name, 'reload')))) return;
  }
  // Some of it may be gone again. WebKit does that where it may not write to the disk.
  if ((await isWhole()) || (await findMissing(language)).length > 0) return;
  // Only now, because without a connection a page is opened as soon as it is here. The home page comes last of all: by it
  // the version is known to be whole.
  const { '': home, ...others } = VERSION.pages;
  for (const [name, page] of [...Object.entries(others), ['', home!] as const]) {
    const bytes = new TextEncoder().encode(page).buffer;
    await store(PAGES, 'x' + name, bytes, VERSION.headers, await checksum(bytes));
  }
}

/** What the whole site takes in this language and is not here. */
async function findMissing(language: string): Promise<string[]> {
  const here = new Set(await namesKept());
  return Object.entries(VERSION.files).filter(([name, [, ahead]]) => (ahead === 'all' || ahead === language) && !here.has(name)).map(([name]) => name);
}

const isWhole = async () => Boolean(await caches.match(SITE, { cacheName: PAGES }));

const load = (name: string, cache: RequestCache) => fetch(SITE + name, { cache, priority: 'low', signal: AbortSignal.timeout(120_000) });

/** Throws away what older versions have left behind, as soon as no page is open that could still need it. */
async function forgetOlder(): Promise<void> {
  // Until this version is here as a whole, an older one has to do when there is no connection.
  if (!(await isWhole())) return;
  // The page that is being opened is not among them yet, and it gets the newest version.
  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (open.length > 0) return;
  for (const name of await caches.keys()) if (name.startsWith(STORES) && name !== FILES && name !== PAGES) await caches.delete(name);
  const files = await caches.open(FILES);
  for (const name of await namesKept()) if (!Object.hasOwn(VERSION.files, name)) await files.delete(SITE + name);
}

/** The result of some work, or nothing if it fails or takes longer than this. */
function within<T>(time: number, work: Promise<T>): Promise<T | undefined> {
  const isOver = new Promise<undefined>((resolve) => setTimeout(resolve, time));
  return Promise.race([work, isOver]).catch(() => undefined);
}
