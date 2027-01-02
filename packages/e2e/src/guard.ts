import type { BrowserContext, ConsoleMessage, Download, Page, Request } from '@playwright/test';
import { listenLikeAReader } from './reader.ts';

/**
 * Watches what goes wrong without showing on the screen, in every page of every test: uncaught errors,
 * errors in the console, anything the Content-Security-Policy had to stop, and above all any request
 * to another address. That files never leave the browser is what the home page promises. Nor does
 * anything of them stay in it: at the end the guard looks for what the site has kept there.
 *
 * Each problem is one line of text. A test that means to cause one says so with `site.expectError()`.
 */
export class Guard {
  private readonly problems: Promise<string | null>[] = [];
  private readonly expected: RegExp[] = [];
  private readonly downloads = new Set<Download>();
  /** What the test has put into the browser itself, as if from an earlier visit. */
  private readonly ownKept = new Set<string>();
  /** What will take the place of a page, asked for and not here yet. */
  private readonly nextPages = new Map<Page, Set<Request>>();

  private constructor(private readonly context: BrowserContext, private readonly origin: string) {}

  static async watch(context: BrowserContext, siteUrl: string): Promise<Guard> {
    const guard = new Guard(context, new URL(siteUrl).origin);
    context.on('weberror', (error) => {
      if (!guard.isBeingLeft(error.page())) guard.add(`Uncaught error: ${describe(error.error())}`);
    });
    context.on('console', (message) => {
      // Some browsers write here that a file is missing, and not which one. It is reported below, with its address.
      if (message.type() !== 'error' || /^Failed to load resource: the server responded with a status of/.test(message.text())) return;
      if (CALLED_OFF.test(message.text())) return;
      // A browser with tabs asks for the icon by itself, also after a test has cut the connection, and then for the usual one.
      if (/\/(icon\.svg|favicon\.ico)$/.test(message.location().url)) return;
      const isBeingLeft = guard.isBeingLeft(message.page());
      guard.add(textOf(message).then((text) => (isPolicy(text) ? text : isBeingLeft ? null : `console.error: ${text}`)));
    });
    context.on('request', (request) => {
      if (!guard.staysHere(request.url())) guard.add(`Request to another address: ${request.method()} ${request.url()}`);
    });
    context.on('response', (response) => {
      const request = response.request();
      const type = response.headers()['content-type'] ?? '';
      // Some hosts answer an address they do not know with their first page. In place of a script, that is a missing file too.
      // A service worker asks for pages as well. What it hands on comes by here once more, as the answer to the page.
      const isPage = type.startsWith('text/html') && request.resourceType() !== 'document' && !request.serviceWorker() && new URL(response.url()).pathname !== '/';
      if (response.status() >= 400 || isPage) guard.add(`Missing file: ${response.url()}`);
    });
    // Firefox takes nothing else in place of a script. If a test has sent that, as `loseFiles()` does, only this is heard of it.
    context.on('requestfailed', (request) => {
      if (request.failure()?.errorText === 'NS_ERROR_CORRUPTED_CONTENT') guard.add(`Missing file: ${request.url()}`);
    });
    context.on('download', (download) => guard.downloads.add(download));
    context.on('page', (page) => guard.watchPage(page));
    await context.addInitScript(reportViolations);
    await context.addInitScript(listenLikeAReader);
    return guard;
  }

  /** A problem that the test means to cause. */
  expect(pattern: RegExp): void {
    this.expected.push(pattern);
  }

  /** The test asked for this download, so it is not one that started by itself. */
  claim(download: Download): void {
    this.downloads.delete(download);
  }

  /** The test has put this into `localStorage`, and it may be anything. */
  ignoreKept(entries: Record<string, string>): void {
    for (const [name, value] of Object.entries(entries)) this.ownKept.add(`${name}: ${value}`);
  }

  /** What went wrong up to now and the test does not expect. */
  async unexpected(): Promise<string[]> {
    await this.catchUp();
    return (await this.soFar()).filter((problem) => !this.expected.some((pattern) => pattern.test(problem)));
  }

  /** What the test expects and has not happened yet. */
  async missing(): Promise<string[]> {
    const problems = await this.soFar();
    return this.expected.filter((pattern) => !problems.some((problem) => pattern.test(problem))).map(String);
  }

  private async soFar(): Promise<string[]> {
    const downloads = [...this.downloads].map((download) => `Downloaded without being asked for: ${download.suggestedFilename()}`);
    return [...(await Promise.all(this.problems)).filter((problem) => problem !== null), ...downloads];
  }

  private add(problem: string | Promise<string | null>): void {
    this.problems.push(Promise.resolve(problem));
  }

  private staysHere(address: string): boolean {
    const url = new URL(address);
    // Edge shows what was downloaded on a page of its own, which is in the browser.
    return ['blob:', 'data:', 'about:', 'edge:'].includes(url.protocol) || url.origin === this.origin;
  }

  private watchPage(page: Page): void {
    page.on('crash', () => this.add('The page crashed'));
    page.on('websocket', (socket) => this.add(`Request to another address: ${socket.url()}`));
    page.on('worker', (worker) => {
      // Only a worker from a blob is under the policy of the page. `underPagePolicy()` in the kit starts them so.
      const { href, protocol } = new URL(worker.url(), page.url());
      if (protocol !== 'blob:') this.add(`Worker without the policy of the page: ${href}`);
      // The browsers write to the console what the policy stops in a worker, except Chromium.
      void worker.evaluate(reportViolations).catch(() => {});
    });
    if (this.context.browser()?.browserType().name() === 'webkit') this.watchLeaving(page);
  }

  /**
   * As soon as another page is asked for, Safari gives up on all that this one is still loading. Until the other one
   * comes, this one goes on, takes that for a lost connection and says so. Nobody is there to see it.
   */
  private watchLeaving(page: Page): void {
    const next = new Set<Request>();
    this.nextPages.set(page, next);
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) next.add(request);
    });
    page.on('requestfailed', (request) => next.delete(request));
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) next.clear();
    });
  }

  private isBeingLeft(page: Page | null): boolean {
    return page !== null && (this.nextPages.get(page)?.size ?? 0) > 0;
  }

  /** What has happened in a page by now is known here before the answer to a question asked afterwards. Here it is what the page has kept. */
  private async catchUp(): Promise<void> {
    const look = async (page: Page) => {
      if (!page.url().startsWith(`${this.origin}/`)) return page.evaluate(() => {});
      this.judge(await page.evaluate(listKept));
    };
    const answers = this.context.pages().flatMap((page) => [look(page), ...page.workers().map((worker) => worker.evaluate(() => {}))]);
    // A page that is closing does not answer, and a worker in the middle of its work may take long.
    await Promise.race([Promise.allSettled(answers), new Promise((resolve) => setTimeout(resolve, 2000))]);
  }

  /** Says of everything that is kept whether it may be there. */
  private judge(kept: Kept[]): void {
    const isAside = kept.some(({ name }) => name === ASIDE);
    for (const { place, name, value } of kept) {
      const isKnown = place === 'localStorage' ? this.ownKept.has(`${name}: ${value}`) || looksLike(KEPT[name], value)
        // What the worker has in there, `host.ts` compares with the build, file by file.
        : place === 'caches' ? /^jackofsome-(files|pages-.+)$/.test(name)
        // Finished files that the browser had no room for elsewhere, as long as their page is open.
        : place === 'private files' && isAside && UUID.test(name);
      if (!isKnown) this.add(`Kept in the browser: ${place}, ${name}: ${value.slice(0, 200)}`);
    }
  }
}

/** Where a page can leave something for the next visit, what it is called there, and what it is, if that is a text. */
interface Kept {
  place: 'localStorage' | 'sessionStorage' | 'cookies' | 'indexedDB' | 'caches' | 'private files';
  name: string;
  value: string;
}

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;
/** A number and its unit, as somebody types it. Nothing of a file looks like that. */
const LIMIT = /^[\p{Nd}\p{P}\p{Zs}]*\p{L}{0,12}\.?$/u;
const UNIT = /^[km]b$/;
const ASIDE = 'jackofsome:files:aside';
/** All that the site keeps in `localStorage`, and how it looks: README, "What stays in the browser". An object is there in JSON. */
const KEPT: Record<string, RegExp | Record<string, RegExp>> = {
  'jackofsome:shell:lang': /^[a-z]{2}$/,
  'jackofsome:resize:form': { type: /^image\/(jpeg|png|webp)$/, bytes: LIMIT, unit: UNIT, side: LIMIT },
  'jackofsome:pdf-compress:form': { bytes: LIMIT, unit: UNIT },
  'jackofsome:pdf-sign:signature': { src: /^data:image\/png;base64,[\w+/]+=*$/, width: /^[\d.]+$/, height: /^[\d.]+$/ },
  [ASIDE]: UUID,
};

function looksLike(look: (typeof KEPT)[string] | undefined, value: string): boolean {
  if (!look || look instanceof RegExp) return look?.test(value) ?? false;
  try {
    return Object.entries(JSON.parse(value) as object).every(([name, field]) => look[name]?.test(String(field)));
  } catch {
    return false;
  }
}

/** Runs in the page: all that is kept there for the next visit. Where the browser does not let it look, nothing can be either. */
async function listKept(): Promise<Kept[]> {
  const found: Kept[] = [];
  const look = async (place: Kept['place'], list: () => [string, string?][] | Promise<[string, string?][]>) => {
    try {
      for (const [name, value = ''] of await list()) found.push({ place, name, value });
    } catch {}
  };
  await Promise.all([
    look('localStorage', () => Object.entries<string>(localStorage)),
    look('sessionStorage', () => Object.entries<string>(sessionStorage)),
    look('cookies', () => document.cookie.split('; ').filter(Boolean).map((cookie) => [cookie])),
    look('indexedDB', async () => (await indexedDB.databases()).map(({ name = '' }) => [name])),
    look('caches', async () => (await caches.keys()).map((name) => [name])),
    look('private files', async () => {
      const names: [string][] = [];
      for await (const name of (await navigator.storage.getDirectory()).keys()) names.push([name]);
      return names;
    }),
  ]);
  return found;
}

/**
 * What Firefox says of a font that was still on its way when the page was left. The number is NS_BINDING_ABORTED: it has
 * called off the font by itself. For a font that is lost there are other numbers. The other one is an error of the script
 * that Playwright has in every worker, when the worker ends before it.
 */
const CALLED_OFF = /^\[JavaScript Error: "(downloadable font: download failed .* status=2152398850 |NS_BINDING_ABORTED: " \{file: "chrome:\/\/juggler\/)/;

/** Runs in the page, and in its workers. */
function reportViolations(): void {
  addEventListener('securitypolicyviolation', (event) => {
    console.error(`Content-Security-Policy: stopped ${event.blockedURI || 'something'} (${event.effectiveDirective})`);
  });
}

const isPolicy = (text: string) => /Content[- ]Security[- ]Policy/i.test(text);

const describe = (error: Error) => (error?.message === undefined ? String(error) : `${error.name}: ${error.message}`);

/**
 * What was written to the console, in the same words in every browser. Of an error Firefox passes on only
 * "JSHandle@object" and Chromium adds where it was thrown, so the text is put together from what was written.
 */
async function textOf(message: ConsoleMessage): Promise<string> {
  const parts = message.args().map((arg) =>
    arg.evaluate((value: unknown) => {
      const words: string[] = [];
      let error = value as Error | undefined;
      for (; typeof error?.message === 'string' && words.length < 5; error = error.cause as Error | undefined) words.push(`${error.name}: ${error.message}`);
      if (words.length > 0) return words.join(', because of ');
      return typeof value === 'object' ? JSON.stringify(value) : String(value);
    }),
  );
  try {
    return parts.length > 0 ? (await Promise.all(parts)).join(' ') : message.text();
  } catch {
    // The page has moved on in the meantime.
    return message.text();
  }
}
