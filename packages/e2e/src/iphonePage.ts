import { EventEmitter, once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { setTimeout as pause } from 'node:timers/promises';
import type { Host } from './host.ts';
import { lendHand, type Point, type Step } from './iphoneInPage.ts';
import type { Simulator } from './simulators.ts';

/** Where the page asks for what it has to do. Nothing of the site is there. */
const HAND = '/hand';
/** For how many milliseconds a test waits for something to appear, or for an answer. These computers are slow. */
const PATIENCE = 60_000;

interface Order {
  code: string;
  done: (value: unknown) => void;
  failed: (error: Error) => void;
}

/**
 * A page in the Safari of an iPhone. Playwright cannot drive that browser, so this is as much of Playwright's page as the rounds through the
 * tools ask for (`every-tool.spec.ts`). What is done in the page, a script does there that the host puts into it (`iphoneInPage.ts`).
 */
export class IphonePage extends EventEmitter {
  /** What Playwright has around a page: whoever watches over it listens here. */
  readonly around = Object.assign(new EventEmitter(), {
    pages: () => [this],
    // The iPhone has one page for everything.
    newPage: async () => this,
    browser: () => ({ browserType: () => ({ name: () => 'webkit' }) }),
    addInitScript: async (act: (arg: unknown) => void, arg?: unknown) => void this.scripts.push(call(act, arg)),
  });
  private readonly scripts = [call(lendHand, HAND)];
  /** The one that is there now. Empty while another one is on its way. */
  private current = '';
  private address = '';
  private arrived: (() => void) | null = null;
  private asking: ServerResponse | null = null;
  private readonly orders = new Map<string, Order>();
  private waiting: string[] = [];
  private readonly files: Uint8Array[] = [];
  private count = 0;

  constructor(private readonly host: Host, private readonly device: Simulator) {
    super();
    // Without it nothing that a page gets goes by a worker, as in the other tests.
    host.replace(/^service-worker\.js$/, '', { status: 404 });
    host.putInFront({
      answers: (request, response) => this.answer(request, response),
      head: `<script src="${HAND}/script.js"></script>`,
      sees: (request, status, type) => {
        if (request.url !== '/service-worker.js') this.around.emit('response', {
          url: () => this.host.url + request.url!.slice(1), status: () => status, headers: () => ({ 'content-type': type }),
          request: () => ({ resourceType: () => request.headers['sec-fetch-dest'], serviceWorker: () => null }),
        });
      },
    });
  }

  /** For the next test: a browser that was never here, and nobody who watches it. */
  async begin(): Promise<void> {
    this.around.removeAllListeners();
    this.removeAllListeners();
    this.scripts.length = 1;
    await this.goto(`${HAND}/empty`);
    await this.run('localStorage.clear()');
  }

  url = () => this.address;
  workers = () => [];
  context = () => this.around;
  /** There is only the one, and the next test needs it. */
  close = async () => {};

  async goto(path: string): Promise<void> {
    const address = new URL(path, this.host.url).href;
    const arrived = new Promise<void>((resolve) => (this.arrived = resolve));
    const isOpen = this.current !== '';
    if (isOpen) await this.run(`hand.goTo(${JSON.stringify(address)})`);
    this.leave('The page was left');
    for (let attempt = 1; ; attempt++) {
      // At the first try Safari is sometimes not ready yet.
      if (!isOpen || attempt > 1) await this.device.open(address);
      if (await Promise.race([arrived.then(() => true), pause(PATIENCE, false)])) break;
      if (attempt === 4) throw new Error(`The iPhone does not open ${path}`);
    }
    await this.run(`document.readyState === 'complete' || new Promise((loaded) => addEventListener('load', loaded, { once: true }))`);
  }

  /** Does something in the page and returns what comes of it. */
  async run<T>(code: string): Promise<T> {
    const number = String(++this.count);
    return new Promise<T>((done, failed) => {
      const late = setTimeout(() => failed(new Error(`The page does not answer: ${code.slice(0, 200)}`)), 2 * PATIENCE);
      const over = <V>(tell: (value: V) => void) => (value: V) => {
        clearTimeout(late);
        this.orders.delete(number);
        tell(value);
      };
      this.orders.set(number, { code, done: over(done as (value: unknown) => void), failed: over(failed) });
      this.waiting.push(number);
      this.next();
    });
  }

  evaluate<T, A>(act: (arg: A) => T | Promise<T>, arg?: A): Promise<T> {
    return this.run(call(act as (arg: unknown) => unknown, arg));
  }

  private next(): void {
    if (!this.asking || this.waiting.length === 0) return;
    this.asking.end(this.waiting.shift());
    this.asking = null;
  }

  /** Nothing comes any more from the page that was there. */
  private leave(why: string): void {
    this.current = '';
    this.asking?.writeHead(410).end();
    this.asking = null;
    this.waiting = [];
    for (const { failed } of this.orders.values()) failed(new Error(why));
  }

  private answer(request: IncomingMessage, response: ServerResponse): boolean {
    const [, folder, what, name = ''] = new URL(request.url!, this.host.url).pathname.split('/');
    if (`/${folder}` !== HAND) return false;
    void this.hear(what!, decodeURIComponent(name), request, response);
    return true;
  }

  private async hear(what: string, name: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await buffer(request).catch(() => null);
    // The page was left while it was still sending.
    if (!body) return;
    const page = String(request.headers.page);
    if (what === 'script.js') return void response.setHeader('content-type', 'text/javascript').end(this.scripts.join(';\n'));
    if (what === 'empty') return void response.setHeader('content-type', 'text/html').end(`<!doctype html><title>Empty</title><script src="${HAND}/script.js"></script>`);
    if (what === 'files') return void response.end(this.files[Number(name)]);
    if (what === 'orders') {
      const order = this.orders.get(name.replace('.js', ''));
      return void response.writeHead(order ? 200 : 404, { 'content-type': 'text/javascript' }).end(`export const act = () => ${order?.code};`);
    }
    if (what === 'here') {
      // Safari opens a page anew by itself if it has crashed.
      if (!this.arrived) this.emit('crash');
      this.leave('The page was opened anew');
      this.current = page;
      this.arrived?.();
      this.arrived = null;
    }
    // Of the page that was there before, nobody wants to know anything.
    if (page !== this.current) return void response.writeHead(410).end();
    this.address = String(request.headers.address);
    if (what === 'next') {
      this.asking = response;
      return this.next();
    }
    response.end();
    if (what === 'done') {
      const { value, error } = JSON.parse(body.toString());
      if (error === undefined) this.orders.get(name)?.done(value);
      else this.orders.get(name)?.failed(new Error(error));
    }
    if (what === 'error') this.around.emit('weberror', { error: () => body.toString(), page: () => this });
    if (what === 'console') this.around.emit('console', { type: () => 'error', text: () => body.toString(), args: () => [], location: () => ({ url: '' }), page: () => this });
    if (what === 'saved') this.hearOfFile(name, body);
  }

  /** Of a file that the site has handed over, in the words that Playwright has for it. */
  private hearOfFile(name: string, bytes: Uint8Array): void {
    let folder = '';
    const file = {
      suggestedFilename: () => name,
      path: async () => {
        folder = await mkdtemp(join(tmpdir(), 'jackofsome-iphone-'));
        await writeFile(join(folder, 'file'), bytes);
        return join(folder, 'file');
      },
      delete: () => rm(folder, { recursive: true }),
    };
    this.around.emit('download', file);
    this.emit('download', file);
  }

  async waitForEvent(name: string, { timeout = PATIENCE } = {}): Promise<unknown> {
    return (await once(this, name, { signal: AbortSignal.timeout(timeout) }))[0];
  }

  /** Lends the page a file, and says where it finds it. */
  lend(bytes: Uint8Array): string {
    return `${HAND}/files/${this.files.push(bytes) - 1}`;
  }

  waitForTimeout(time: number): Promise<void> {
    return pause(time);
  }

  async screenshot({ path }: { path: string }): Promise<void> {
    await this.device.picture(path);
  }

  locator(css: string): IphoneLocator {
    return new IphoneLocator(this, []).locator(css);
  }

  getByRole(role: string, options?: Named): IphoneLocator {
    return new IphoneLocator(this, []).getByRole(role, options);
  }

  getByText(text: string, options?: Exact): IphoneLocator {
    return new IphoneLocator(this, []).getByText(text, options);
  }

  getByLabel(label: string, options?: Exact): IphoneLocator {
    return new IphoneLocator(this, []).getByLabel(label, options);
  }

  /** The finger, which Playwright calls a mouse. */
  readonly mouse = {
    at: { x: 0, y: 0 },
    isDown: false,
    move: async (x: number, y: number, { steps = 1 } = {}) => {
      const { at, isDown } = this.mouse;
      this.mouse.at = { x, y };
      // Of a finger in the air no page hears.
      for (let step = 1; isDown && step <= steps; step++) await this.touch('move', { x: at.x + ((x - at.x) * step) / steps, y: at.y + ((y - at.y) * step) / steps });
    },
    down: async () => {
      this.mouse.isDown = true;
      await this.touch('down', this.mouse.at);
      // Where a finger scrolls the page, it has to rest before it draws.
      await pause(500);
    },
    up: async () => {
      this.mouse.isDown = false;
      await this.touch('up', this.mouse.at);
    },
  };

  readonly keyboard = {
    press: (key: string) => this.run<void>(`hand.press(${JSON.stringify(key)})`),
    insertText: (text: string) => this.run<void>(`hand.write(${JSON.stringify(text)})`),
    type: async (text: string) => {
      for (const letter of text) await this.keyboard.insertText(letter);
    },
  };

  async tap(at: Point): Promise<void> {
    await this.touch('down', at);
    await this.touch('up', at);
  }

  private async touch(what: 'down' | 'move' | 'up', { x, y }: Point): Promise<void> {
    await this.run(`hand.touch('${what}', ${x}, ${y})`);
  }
}

interface Exact { exact?: boolean }
interface Named extends Exact { name?: string }

/** Something on that page, found anew for everything that is done with it. */
class IphoneLocator {
  constructor(private readonly page: IphonePage, private readonly steps: Step[]) {}

  private and(step: Step): IphoneLocator {
    return new IphoneLocator(this.page, [...this.steps, step]);
  }

  locator = (css: string) => this.and({ css });
  getByRole = (role: string, options: Named = {}) => this.and({ role, ...options });
  getByText = (text: string, options: Exact = {}) => this.and({ text, ...options });
  getByLabel = (label: string, options: Exact = {}) => this.and({ label, ...options });
  first = () => this.and({ nth: 0 });
  last = () => this.and({ nth: -1 });

  evaluate<T, A>(act: (element: HTMLElement, arg: A) => T | Promise<T>, arg?: A): Promise<T> {
    return this.page.run(`hand.one(${JSON.stringify(this.steps)}).then((found) => (${act})(found, ${JSON.stringify(arg)}))`);
  }

  private all<T>(act: (elements: HTMLElement[]) => T): Promise<T> {
    return this.page.run(`(${act})(hand.find(${JSON.stringify(this.steps)}))`);
  }

  count = () => this.all((found) => found.length);
  allTextContents = () => this.all((found) => found.map((each) => each.textContent ?? ''));
  textContent = () => this.evaluate((element) => element.textContent);
  inputValue = () => this.evaluate((element) => (element as HTMLInputElement).value);
  isVisible = () => this.all((found) => found.length > 0 && window.hand.isSeen(found[0]!));
  isEnabled = () => this.evaluate((element) => !element.matches(':disabled'));
  scrollIntoViewIfNeeded = () => this.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  boundingBox = () => this.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  });

  async waitFor({ state = 'visible' }: { state?: 'visible' | 'hidden' } = {}): Promise<void> {
    await this.until(async () => (await this.isVisible()) === (state === 'visible') || `it is not ${state}`);
  }

  /** Where the finger finds it, once it is there, can be pressed, and has come to rest. */
  private async reach(place?: Point): Promise<Point> {
    let last: Point | string = '';
    return this.until(async () => {
      const before = last;
      last = await this.page.run<Point | string>(`hand.reach(${JSON.stringify(this.steps)}, ${JSON.stringify(place)})`);
      if (typeof last === 'string') return last;
      return typeof before !== 'string' && Math.hypot(last.x - before.x, last.y - before.y) < 1 ? last : 'it moves';
    });
  }

  async click({ position, trial = false }: { position?: Point; trial?: boolean } = {}): Promise<void> {
    const point = await this.reach(position);
    if (!trial) await this.page.tap(point);
  }

  async check(): Promise<void> {
    if (!(await this.evaluate((box) => (box as HTMLInputElement).checked))) await this.click();
  }

  async fill(text: string): Promise<void> {
    await this.reach();
    await this.evaluate((field) => {
      field.focus();
      (field as HTMLInputElement).select();
    });
    await this.page.keyboard.insertText(text);
    const is = await this.inputValue();
    if (is !== text) throw new Error(`The field says "${is}", and not "${text}"`);
  }

  async selectOption(value: string): Promise<void> {
    await this.reach();
    await this.evaluate((field, value) => {
      (field as HTMLSelectElement).value = value;
      for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
    }, value);
  }

  async setInputFiles(files: { name: string; mimeType: string; buffer: Buffer } | { name: string; mimeType: string; buffer: Buffer }[]): Promise<void> {
    const lent = [files].flat().map(({ name, mimeType, buffer }) => ({ name, type: mimeType, address: this.page.lend(buffer) }));
    await this.evaluate((field, lent) => window.hand.give(field as HTMLInputElement, lent), lent);
  }

  /** Asks until the answer is no longer a text, which says why not yet. */
  private async until<T>(ask: () => Promise<T | string>): Promise<T> {
    for (const end = Date.now() + PATIENCE; ; await pause(100)) {
      const answer = await ask();
      if (typeof answer !== 'string') return answer;
      if (Date.now() > end) throw new Error(`${JSON.stringify(this.steps)}: ${answer}`);
    }
  }
}

/** What a page runs when it is given this. */
const call = (act: (arg: never) => unknown, arg?: unknown) => `(${act})(${JSON.stringify(arg)})`;
