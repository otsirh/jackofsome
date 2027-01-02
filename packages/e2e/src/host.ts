import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { test } from './test.ts';

interface Answer {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

/** What a test puts before the site. */
interface InFront {
  /** Gets every request first, and says whether it answers it. */
  answers: (request: IncomingMessage, response: ServerResponse) => boolean;
  /** What every page has at the end of its head. At the beginning, Safari's engine would not open the tool. */
  head: string;
  /** Hears what the site answers. */
  sees: (request: IncomingMessage, status: number, type: string) => void;
}

/** The site as one deploy leaves it: what it answers for an address. */
type Version = (path: string) => Promise<Answer>;

/**
 * The host of the site, for one test alone. It can go away, and it can get a new version of the site. The tests for the
 * service worker need one: what a worker asks for, Playwright shows and changes only in Chromium, and the others do not
 * tell it either that the connection is gone.
 *
 * It passes on the answers of the host that all tests share, so the headers and the 404 are those of Cloudflare.
 */
export class Host {
  /** What browsers have asked for since the test last emptied it, without the slash in front. */
  readonly asked: string[] = [];
  /** All that there have been in this test. The last one is there now. */
  private readonly versions: Version[];
  private state: 'answers' | 'is gone' | 'is silent' = 'answers';
  private readonly replaced: [files: RegExp, change: (answer: Answer) => Answer][] = [];
  private inFront: InFront | null = null;
  // While a test makes a large file, nothing is heard here for seconds. A connection that has been quiet for that long would be closed
  // then, also if a question has just come on it.
  private readonly server = createServer({ keepAliveTimeout: 0 }, (request, response) => void this.answer(request, response));

  private constructor(private readonly origin: string) {
    this.versions = [(path) => ask(origin + path)];
  }

  static async start(origin: string): Promise<Host> {
    const host = new Host(origin.replace(/\/$/, ''));
    await new Promise<void>((ready) => host.server.listen(0, '127.0.0.1', ready));
    return host;
  }

  get url(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((stopped) => this.server.close(stopped));
  }

  /** From now on nobody gets through to it: a tunnel, an aeroplane, a cable that is not plugged in. */
  disconnect(): void {
    this.state = 'is gone';
    this.server.closeAllConnections();
  }

  /** From now on it takes every question and answers none, as on a connection that is only there by name. */
  fallSilent(): void {
    this.state = 'is silent';
  }

  reconnect(): void {
    this.state = 'answers';
    // Whoever has waited until now gets no answer any more.
    this.server.closeAllConnections();
  }

  /**
   * Puts the next version of the site in the place of this one. All code, styles and texts have other names and other
   * contents, as after a change in what they share, and the old ones are gone. Pictures and fonts stay as they are. The
   * headline of the home page says in English which version it is.
   */
  async deploy(): Promise<void> {
    this.versions.push(await makeVersion(this.origin, this.versions.length));
  }

  /** Puts a site that is served at another address in the place of this one. */
  put(origin: string): void {
    this.versions.push((path) => ask(origin + path));
  }

  /** Answers with this in the place of the files whose names match, whatever the version. The last one that matches counts. */
  replace(files: RegExp, body: string, { type = 'text/javascript', status = 200 }: { type?: string; status?: number } = {}): void {
    this.replaced.push([files, ({ headers }) => ({ status, headers: { ...headers, 'content-type': type }, body: Buffer.from(body) })]);
  }

  putInFront(inFront: InFront): void {
    this.inFront = inFront;
  }

  /** Takes back all that `replace` has done. */
  restore(): void {
    this.replaced.length = 0;
  }

  /**
   * Waits until the browser has kept the version that is there now, with all that it needs in a language. From then on
   * the site works without the host.
   */
  async isKept(page: Page, lang = 'en'): Promise<void> {
    const { name, files, pages } = await this.readList();
    const needed = Object.keys(files).filter((file) => files[file]!.some((for_) => for_ === 'all' || for_ === lang));
    const wanted = [...needed.map((file) => `${FILES}/${file}`), ...Object.keys(pages).map((address) => `${pagesOf(name)}/${address}`)];
    const findMissing = async () => {
      const kept = new Set((await page.evaluate(listStored, false)).map(({ store, path }) => store + path));
      // A few of them say enough when a test fails.
      return wanted.filter((one) => !kept.has(one)).slice(0, 3);
    };
    await expect.poll(findMissing, { message: 'What the browser has not kept yet', timeout: 30_000 }).toEqual([]);
  }

  /** What the browser keeps, and the version that is there now does not have. */
  async findOlder(page: Page): Promise<string[]> {
    const { name, files } = await this.readList();
    const stored = await page.evaluate(listStored, false);
    return stored.filter(({ store, path }) => (store === FILES ? !Object.hasOwn(files, path.slice(1)) : store !== pagesOf(name))).map(({ store, path }) => store + path);
  }

  /** What the browser has stored for the worker and is not, to the last byte, a file of the site in one of its versions. */
  async findStrangers(context: BrowserContext): Promise<string[]> {
    this.restore();
    this.reconnect();
    const page = await context.newPage();
    // Any file will do that belongs to the site and starts nothing.
    await page.goto(`${this.url}robots.txt`);
    const stored = await page.evaluate(listStored, true);
    await page.close();
    const strangers = await Promise.all(stored.map(async ({ store, path, digest }) => {
      const answers = await Promise.all(this.versions.map((version) => version(path)));
      const isOwn = !path.includes('?') && answers.some(({ status, body }) => status === 200 && createHash('sha256').update(body).digest('hex') === digest);
      return isOwn ? [] : [store + path];
    }));
    return strangers.flat();
  }

  /** What the worker says that is in the version that is there now. */
  private async readList(): Promise<List> {
    const { status, body } = await this.versions.at(-1)!('/service-worker.js');
    expect(status, 'The site has a service worker').toBe(200);
    return JSON.parse(LIST.exec(body.toString())![1]!) as List;
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (this.inFront?.answers(request, response)) return;
    const path = request.url!;
    const name = path.slice(1).replace(/\?.*/, '');
    // The page does without the web manifest. But WebKit asks for it with every page, waits for it, and complains if it
    // does not come, in other words on every system.
    if (this.state !== 'answers' && name !== 'manifest.webmanifest') return void (this.state === 'is gone' && request.socket.destroy());
    this.asked.push(name);
    const real = await this.versions.at(-1)!(path);
    const { status, headers, body: found } = this.replaced.findLast(([files]) => files.test(name))?.[1](real) ?? real;
    const type = headers['content-type'] ?? '';
    const body = this.inFront && type.startsWith('text/html') ? Buffer.from(found.toString().replace('</head>', `${this.inFront.head}</head>`)) : found;
    this.inFront?.sees(request, status, type);
    // Packed, as Cloudflare does it. Otherwise no test would notice if what is kept were unpacked once more.
    const isPacked = /text|javascript|json/.test(type) && /\bgzip\b/.test(String(request.headers['accept-encoding']));
    response.writeHead(status, isPacked ? { ...headers, 'content-encoding': 'gzip' } : headers).end(isPacked ? gzipSync(body, { level: 1 }) : body);
  }
}

/** The first line of the worker: what is in the build. See `VERSION` in apps/web/src/service-worker.ts. */
const LIST = /^const VERSION = (.*);\n/;
interface List {
  name: string;
  files: Record<string, string[]>;
  pages: Record<string, string>;
}

/** The stores of the worker. See `FILES` and `PAGES` in apps/web/src/service-worker.ts. */
const FILES = 'jackofsome-files';
const pagesOf = (version: string) => `jackofsome-pages-${version}`;

interface Stored {
  store: string;
  /** With the slash in front, and with whatever comes after the name. */
  path: string;
  /** The SHA-256 of what is stored there. It takes a while for all of them, so only if it is asked for. */
  digest?: string;
}

/** Runs in the page: all that is in the stores, whoever has put it there. */
async function listStored(withDigest: boolean): Promise<Stored[]> {
  const found: Stored[] = [];
  for (const store of await caches.keys()) {
    const files = await caches.open(store);
    for (const request of await files.keys()) {
      const { pathname, search } = new URL(request.url);
      const stored: Stored = { store, path: pathname + search };
      if (withDigest) {
        const digest = await crypto.subtle.digest('SHA-256', await (await files.match(request))!.arrayBuffer());
        stored.digest = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      }
      found.push(stored);
    }
  }
  return found;
}

/** The answers of the shared host. They stay the same for as long as the tests run. */
const answers = new Map<string, Promise<Answer>>();

function ask(address: string): Promise<Answer> {
  let answer = answers.get(address);
  if (!answer) {
    const get = () => fetch(address, { redirect: 'manual' });
    // On a busy computer a connection may be used again just when the other side has closed it. A new one is not.
    answer = get().catch(get).then(async (response) => {
      const headers = Object.fromEntries(response.headers);
      // They speak of the way from there to here.
      for (const name of ['connection', 'content-encoding', 'content-length', 'date', 'keep-alive', 'transfer-encoding']) delete headers[name];
      return { status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) };
    });
    answers.set(address, answer);
  }
  return answer;
}

/** The name of a script or a style, which ends with eight characters that come from what is in it. */
const NAME = /[\w.-]+-[\w-]{8}\.(?:m?js|css)\b/g;
const isText = ({ headers }: Answer) => /html|javascript|css/.test(headers['content-type'] ?? '');

/** The scripts and styles of a build, found the way a browser finds them: each names the ones that it needs. */
async function findCode(origin: string): Promise<string[]> {
  const found = new Set<string>();
  const look = async (address: string): Promise<void> => {
    const answer = await ask(address);
    if (answer.status !== 200) return;
    const names = (answer.body.toString().match(NAME) ?? []).filter((name) => !found.has(name));
    for (const name of names) found.add(name);
    await Promise.all(names.map((name) => look(`${origin}/assets/${name}`)));
  };
  await look(`${origin}/`);
  // Libraries mention files in their code that are not there.
  const isThere = await Promise.all([...found].map(async (name) => (await ask(`${origin}/assets/${name}`)).status === 200));
  return [...found].filter((_, index) => isThere[index]);
}

const versions = new Map<string, Promise<Version>>();

function makeVersion(origin: string, number: number): Promise<Version> {
  const key = `${origin} ${number}`;
  if (!versions.has(key)) versions.set(key, rewrite(origin, number));
  return versions.get(key)!;
}

/** The same site with other names, and with the number of the version in the headline. */
async function rewrite(origin: string, number: number): Promise<Version> {
  const newNames = new Map((await findCode(origin)).map((name) => [name, turn(name, number)]));
  const oldNames = new Map([...newNames].map(([old, name]) => [name, old]));
  const rename = (text: string) => text.replace(NAME, (name) => newNames.get(name) ?? name);
  const renew = (body: Buffer) => Buffer.from(rename(body.toString()).replaceAll('Drop a file, get it done', `Drop a file, get it done (${number})`));

  const version: Version = async (path) => {
    const name = path.replace('/assets/', '');
    // One of the version before.
    if (newNames.has(name)) return ask(`${origin}/assets/none.js`);
    const answer = await ask(oldNames.has(name) ? `${origin}/assets/${oldNames.get(name)}` : origin + path);
    if (path === '/service-worker.js') return { ...answer, body: await renewWorker(answer.body) };
    return answer.status === 200 && isText(answer) ? { ...answer, body: renew(answer.body) } : answer;
  };

  /** The list in the worker says what is in the files, so it is another one too. */
  const renewWorker = async (body: Buffer): Promise<Buffer> => {
    const code = renew(body).toString();
    const list = LIST.exec(code);
    if (!list) return body;
    const { name, files, ...rest } = JSON.parse(list[1]!) as List;
    for (const [file, about] of Object.entries(files)) {
      if (oldNames.has(file.replace('assets/', ''))) about[0] = checksum((await version(`/${file}`)).body);
    }
    return Buffer.from(code.replace(LIST, () => `const VERSION = ${JSON.stringify({ name: `${name}-${number}`, files, ...rest })};\n`));
  };
  return version;
}

/** Another name for a file, and not the one of any other: the eight characters move around in a circle. */
function turn(name: string, by: number): string {
  const end = name.search(/\.m?\w+$/);
  const hash = name.slice(end - 8, end);
  return name.slice(0, end - 8) + hash.slice(by) + hash.slice(0, by) + name.slice(end);
}

const checksum = (bytes: Buffer) => createHash('sha256').update(bytes).digest('base64').slice(0, 16);

/**
 * For tests of the service worker, on a host that each has for itself. All other tests go without the worker: they take
 * files away with `page.route()`, which does not see what a worker asks for, and they would all have to wait for a site
 * that is fetched to the last file.
 */
export const testWithWorker = test.extend<{ host: Host; onlyFilesOfTheSite: void }>({
  host: async ({ isMobile }, use, testInfo) => {
    testInfo.skip(isMobile, 'The phone has the same engine as webkit, and what is kept does not depend on how wide a page is');
    const host = await Host.start(process.env.E2E_ORIGIN!);
    await use(host);
    await host.stop();
  },
  baseURL: async ({ host }, use) => use(host.url),
  serviceWorkers: 'allow',
  // Without a folder to write to, WebKit forgets what is in a store as soon as neither a page nor a worker has it open,
  // and that is so for a moment after every deploy. Safari has a folder, and forgets nothing.
  context: async ({ context, browserName, playwright }, use) => {
    if (browserName !== 'webkit') return use(context);
    // Without a name for it, Playwright makes one and clears it away.
    const withFolder = await playwright.webkit.launchPersistentContext('');
    await use(withFolder);
    await withFolder.close();
  },
  // After every one of these tests, whatever it was about: nothing that the person has opened may ever be in there.
  onlyFilesOfTheSite: [
    async ({ context, host }, use) => {
      await use();
      expect.soft(await host.findStrangers(context), 'What the worker has stored, and is no file of the site').toEqual([]);
    },
    { auto: true, box: true },
  ],
});
