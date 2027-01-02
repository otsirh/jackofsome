import { beforeEach, describe, expect, test, vi } from 'vitest';

/** The few parts of a page that the code under test touches: its links, and the script that it starts with. */
class Link {
  tag = 'link';
  rel = '';
  as = '';
  href = '';
  src = '';
  media = '';
  crossOrigin: string | null = null;
  sheet: { cssRules: object[] } | null = null;
  onload = () => {};
  onerror = () => {};
  remove() {
    inPage.splice(inPage.indexOf(this), 1);
  }
  /** Knows only selectors such as `[src="…"], link[rel="…"][href="…"]:not([media])`. */
  matches(selector: string) {
    return selector.split(', ').some((one) =>
      ['', this.tag].includes(/^\w*/.exec(one)![0]) &&
      !(one.endsWith(':not([media])') && this.media) &&
      [...one.matchAll(/\[(rel|href|src)="([^"]+)"\]/g)].every(([, name, value]) => this[name as 'rel'] === value));
  }
}

let inPage: Link[];
let load: typeof import('../src/preload.ts').__vitePreload;
/** What the host answers when a file is fetched. */
let answer: (address: string) => Response | Promise<Response>;
const fetched = vi.fn(async (address: string, _options: RequestInit) => answer(address));
const theFile = (address: string) => new Response('', { headers: { 'Content-Type': address.endsWith('.css') ? 'text/css' : 'text/javascript' } });
const homePage = () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
/** The scripts that have been started by themselves. */
let started: string[];

/** Each test begins as a page that has loaded nothing yet. */
async function openPage(engine: 'Safari' | 'another') {
  inPage = [];
  started = [];
  answer = theFile;
  fetched.mockClear();
  vi.stubGlobal('fetch', fetched);
  vi.stubGlobal('matchMedia', () => ({ matches: engine === 'Safari' }));
  vi.stubGlobal('document', {
    createElement: () => new Link(),
    querySelector: (selector: string) => inPage.find((link) => link.matches(selector)) ?? null,
    querySelectorAll: (selector: string) => inPage.filter((link) => link.matches(selector)),
    head: { append: (link: Link) => inPage.push(link) },
  });
  vi.resetModules();
  for (const file of ['shared.js', 'tool.js']) vi.doMock(`/assets/${file}`, () => (started.push(file), {}));
  ({ __vitePreload: load } = await import('../src/preload.ts'));
}

/** The page itself has this in it, as the build has written it. */
const bring = (about: Partial<Link>) => void inPage.push(Object.assign(new Link(), about));
/** The last one, if there are several to the same file: the one that the code under test has made. */
const link = (file: string) => inPage.findLast((link) => link.href === `/assets/${file}`)!;
const files = ['assets/shared.js', 'assets/tool.js', 'assets/tool.css'];
const settle = () => new Promise((resolve) => setTimeout(resolve));
const asked = () => fetched.mock.calls.map(([address, { cache }]) => [address, cache]);

describe('in every browser but Safari', () => {
  beforeEach(() => openPage('another'));

  test('a part starts when all of its files are here, and nobody asks for a script before that', async () => {
    let letGo = (_: Response) => {};
    answer = (address) => (address === '/assets/shared.js' ? new Promise((resolve) => (letGo = resolve)) : theFile(address));
    const start = vi.fn(async () => 'tool');
    const loading = load(start, files);
    expect(asked()).toEqual([['/assets/shared.js', 'default'], ['/assets/tool.js', 'default']]);
    expect(inPage.map(({ rel, href }) => [rel, href])).toEqual([['stylesheet', '/assets/tool.css']]);
    link('tool.css').onload();
    await settle();
    expect(start).not.toHaveBeenCalled();
    letGo(theFile('/assets/shared.js'));
    await expect(loading).resolves.toBe('tool');
    expect(started).toEqual([]);
  });

  test.each([
    ['no answer', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a page', homePage],
    ['an error', () => new Response('', { status: 502, headers: { 'Content-Type': 'text/javascript' } })],
  ])('a part does not start with %s in place of a script, and the next time only that one is fetched, past the caches', async (_, wrong) => {
    answer = (address) => (address === '/assets/shared.js' ? wrong() : theFile(address));
    const start = vi.fn(async () => 'tool');
    for (const cache of ['default', 'reload']) {
      const loading = load(start, files);
      link('tool.css').onload();
      await expect(loading).rejects.toThrow();
      expect(fetched).toHaveBeenLastCalledWith(expect.any(String), { cache });
    }
    expect(start).not.toHaveBeenCalled();

    answer = theFile;
    await expect(load(start, files)).resolves.toBe('tool');
    expect(asked()).toEqual([['/assets/shared.js', 'default'], ['/assets/tool.js', 'default'], ['/assets/shared.js', 'reload'], ['/assets/shared.js', 'reload']]);
    expect(inPage).toHaveLength(1);
  });
});

test('nobody asks for a file as a blob, which Chromium now and then fails to make of one that is still coming from the service worker', async () => {
  await openPage('another');
  answer = (address) => Object.assign(theFile(address), { blob: () => Promise.reject(new TypeError('Failed to fetch')) });
  await expect(load(async () => 'tool', ['assets/tool.js'])).resolves.toBe('tool');
});

describe('in Safari', () => {
  beforeEach(() => openPage('Safari'));

  test('a script is asked for as a script, or it would come twice, and each starts after those that it imports', async () => {
    const start = vi.fn(async () => 'tool');
    const loading = load(start, files);
    expect(inPage.map(({ rel, as, href }) => [rel, as, href])).toEqual([
      ['preload', 'script', '/assets/shared.js'], ['preload', 'script', '/assets/tool.js'], ['stylesheet', '', '/assets/tool.css'],
    ]);
    link('tool.js').onload();
    link('tool.css').onload();
    await settle();
    expect(started).toEqual([]);
    link('shared.js').onload();
    await expect(loading).resolves.toBe('tool');
    expect(started).toEqual(['shared.js', 'tool.js']);
    expect(fetched).not.toHaveBeenCalled();
  });

  test('a script that did not come is fetched past the caches, and then no link asks for it', async () => {
    const start = vi.fn(async () => 'tool');
    const first = load(start, files);
    link('tool.js').onload();
    link('tool.css').onload();
    link('shared.js').onerror();
    await expect(first).rejects.toThrow('/assets/shared.js');
    expect(started).toEqual([]);

    answer = homePage;
    await expect(load(start, files)).rejects.toThrow('/assets/shared.js');
    answer = theFile;
    await expect(load(start, files)).resolves.toBe('tool');
    expect(asked()).toEqual([['/assets/shared.js', 'reload'], ['/assets/shared.js', 'reload']]);
    expect(inPage.map(({ href }) => href)).toEqual(['/assets/tool.js', '/assets/tool.css']);
  });

  test('a page that passed for a script is found out before anything imports it, and all scripts are doubted', async () => {
    bring({ tag: 'script', src: '/assets/first.js' });
    vi.doMock('/assets/first.js', () => ({}));
    vi.doMock('/assets/shared.js', () => Promise.reject(new TypeError("'text/html' is not a valid JavaScript MIME type")));
    const start = vi.fn(async () => 'tool');
    const first = load(start, ['assets/first.js', ...files]);
    for (const file of ['shared.js', 'tool.js', 'tool.css']) link(file).onload();
    await expect(first).rejects.toThrow();
    expect(started).toEqual([]);
    expect(start).not.toHaveBeenCalled();

    vi.doMock('/assets/shared.js', () => (started.push('shared.js'), {}));
    await expect(load(start, ['assets/first.js', ...files])).resolves.toBe('tool');
    expect(started).toEqual(['shared.js', 'tool.js']);
    expect(asked()).toEqual([['/assets/shared.js', 'reload'], ['/assets/tool.js', 'reload']]);
    // The page keeps the script it started with, and the styles, which are what they said they were.
    expect(inPage.map(({ src, href }) => src || href)).toEqual(['/assets/first.js', '/assets/tool.css']);
  });
});

describe.each(['Safari', 'another'] as const)('in any browser: %s', (engine) => {
  beforeEach(() => openPage(engine));
  /** The links that the code under test has made say that their files are here. */
  const arrive = (...names: string[]) => names.forEach((file) => link(file)?.onload());

  test('a page in place of a style sheet is no style sheet, and the next time there is a new link', async () => {
    const first = load(async () => 'tool', ['assets/tool.css']);
    // What Chrome makes of it: loaded, and empty.
    link('tool.css').sheet = { cssRules: [] };
    arrive('tool.css');
    await expect(first).rejects.toThrow('/assets/tool.css');
    expect(inPage).toHaveLength(0);

    // Past the caches first. Safari would give the new link what it gave the old one, if the page has asked for the file ahead.
    answer = homePage;
    await expect(load(async () => 'tool', ['assets/tool.css'])).rejects.toThrow('/assets/tool.css');
    expect(inPage).toHaveLength(0);
    answer = theFile;
    const second = load(async () => 'tool', ['assets/tool.css']);
    await settle();
    expect(fetched).toHaveBeenLastCalledWith('/assets/tool.css', { cache: 'reload' });
    link('tool.css').sheet = { cssRules: [{}] };
    arrive('tool.css');
    await expect(second).resolves.toBe('tool');
  });

  test('a file that two parts share is waited for by both and fetched once', async () => {
    const both = [load(async () => 'one', ['assets/shared.js']), load(async () => 'two', ['assets/shared.js'])];
    expect(fetched.mock.calls.length + inPage.length).toBe(1);
    arrive('shared.js');
    await expect(Promise.all(both)).resolves.toEqual(['one', 'two']);
  });

  test('a script that runs in the page is here for good, also if another part that needs it does not start', async () => {
    const start = vi.fn(async () => 'one');
    const first = load(start, ['assets/shared.js']);
    arrive('shared.js');
    await expect(first).resolves.toBe('one');

    // Such as what is fetched in advance for later, when the connection is lost in the middle of it.
    const another = load(() => Promise.reject(new TypeError('Importing a module script failed.')), files);
    arrive('tool.js', 'tool.css');
    await expect(another).rejects.toThrow('Importing');
    answer = () => Promise.reject(new TypeError('Failed to fetch'));
    await expect(load(start, ['assets/shared.js'])).resolves.toBe('one');
  });

  test('what the site itself has started with is not fetched again', async () => {
    bring({ tag: 'script', src: '/assets/shared.js' });
    bring({ rel: 'modulepreload', href: '/assets/tool.js' });
    bring({ rel: 'stylesheet', href: '/assets/tool.css' });
    await expect(load(async () => 'tool', files)).resolves.toBe('tool');
    expect(inPage).toHaveLength(3);
    expect(fetched).not.toHaveBeenCalled();
  });

  test('what the page names for its tool is waited for like everything else, because it may still be on its way or lost', async () => {
    bring({ rel: 'modulepreload', media: '(-webkit-animation)', href: '/assets/tool.js' });
    bring({ rel: 'preload', as: 'fetch', href: '/assets/tool.js' });
    bring({ rel: 'preload', as: 'style', href: '/assets/tool.css' });
    answer = () => Promise.reject(new TypeError('Failed to fetch'));
    const start = vi.fn(async () => 'tool');
    const first = load(start, ['assets/tool.js', 'assets/tool.css']);
    link('tool.js').onerror();
    link('tool.css').onerror();
    await expect(first).rejects.toThrow();
    await settle();
    expect(start).not.toHaveBeenCalled();
    // Neither the links of the page are left nor those that have failed.
    expect(inPage).toHaveLength(0);

    answer = theFile;
    const second = load(start, ['assets/tool.js', 'assets/tool.css']);
    await settle();
    expect(asked().slice(-2)).toEqual([['/assets/tool.js', 'reload'], ['/assets/tool.css', 'reload']]);
    arrive('tool.css');
    await expect(second).resolves.toBe('tool');
  });
});
