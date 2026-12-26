import { beforeEach, expect, test, vi } from 'vitest';

/** The few parts of a page that the code under test touches: its links, and the script that it starts with. */
class Link {
  tag = 'link';
  rel = '';
  href = '';
  src = '';
  crossOrigin: string | null = null;
  sheet: { cssRules: object[] } | null = null;
  onload = () => {};
  onerror = () => {};
  relList = { supports: () => knowsModuleLinks };
  remove() {
    inPage.splice(inPage.indexOf(this), 1);
  }
  /** Knows only selectors such as `[src="…"], link[rel="…"][href="…"]`. */
  matches(selector: string) {
    return selector.split(', ').some((one) =>
      ['', this.tag].includes(/^\w*/.exec(one)![0]) &&
      [...one.matchAll(/\[(rel|href|src)="([^"]+)"\]/g)].every(([, name, value]) => this[name as 'rel'] === value));
  }
}

let inPage: Link[];
let knowsModuleLinks: boolean;
let load: typeof import('../src/preload.ts').__vitePreload;
/** What the host answers when a file is asked for past the caches. */
let answer: (address: string) => Response;
const fetched = vi.fn(async (address: string, _options: RequestInit) => answer(address));
const theFile = (address: string) => new Response('', { headers: { 'Content-Type': address.endsWith('.css') ? 'text/css' : 'text/javascript' } });
const homePage = () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

beforeEach(async () => {
  inPage = [];
  knowsModuleLinks = true;
  answer = theFile;
  fetched.mockClear();
  vi.stubGlobal('fetch', fetched);
  vi.stubGlobal('document', {
    createElement: () => new Link(),
    querySelector: (selector: string) => inPage.find((link) => link.matches(selector)) ?? null,
    querySelectorAll: (selector: string) => inPage.filter((link) => link.matches(selector)),
    head: { append: (link: Link) => inPage.push(link) },
  });
  // Each test starts as a page that has loaded nothing yet.
  vi.resetModules();
  ({ __vitePreload: load } = await import('../src/preload.ts'));
});

/** The page itself has this in it, as the build has written it. */
const bring = (about: Partial<Link>) => void inPage.push(Object.assign(new Link(), about));
/** The last one, if there are several to the same file: the one that the code under test has made. */
const link = (file: string) => inPage.findLast((link) => link.href === `/assets/${file}`)!;
const files = ['assets/tool.js', 'assets/shared.js', 'assets/tool.css'];
const settle = () => new Promise((resolve) => setTimeout(resolve));

test('a part starts when all of its files are here, and not before', async () => {
  const start = vi.fn(async () => 'tool');
  const loading = load(start, files);
  expect(inPage.map(({ rel, href }) => [rel, href])).toEqual([
    ['modulepreload', '/assets/tool.js'], ['modulepreload', '/assets/shared.js'], ['stylesheet', '/assets/tool.css'],
  ]);
  link('tool.js').onload();
  link('tool.css').onload();
  await settle();
  expect(start).not.toHaveBeenCalled();
  link('shared.js').onload();
  await expect(loading).resolves.toBe('tool');
});

test('a part does not start without one of its files, and the next time only that one is fetched', async () => {
  const start = vi.fn(async () => 'tool');
  const first = load(start, files);
  link('tool.js').onload();
  link('tool.css').onload();
  link('shared.js').onerror();
  await expect(first).rejects.toThrow('/assets/shared.js');
  // Started without it, the part would be lost to Safari until the page is loaded again.
  expect(start).not.toHaveBeenCalled();
  expect(inPage.map(({ href }) => href)).toEqual(['/assets/tool.js', '/assets/tool.css']);

  await expect(load(start, files)).resolves.toBe('tool');
  expect(fetched.mock.calls.map(([address]) => address)).toEqual(['/assets/shared.js']);
});

test('a script that failed is asked for past the caches, which may keep a wrong answer', async () => {
  const start = vi.fn(async () => 'tool');
  const first = load(start, ['assets/tool.js']);
  link('tool.js').onerror();
  await expect(first).rejects.toThrow('/assets/tool.js');

  // The host has no such file yet, and gives its home page.
  answer = homePage;
  await expect(load(start, ['assets/tool.js'])).rejects.toThrow('/assets/tool.js');
  answer = () => new Response('', { status: 502 });
  await expect(load(start, ['assets/tool.js'])).rejects.toThrow('/assets/tool.js');
  expect(start).not.toHaveBeenCalled();

  answer = theFile;
  await expect(load(start, ['assets/tool.js'])).resolves.toBe('tool');
  expect(fetched).toHaveBeenCalledTimes(3);
  expect(fetched).toHaveBeenLastCalledWith('/assets/tool.js', { cache: 'reload' });
  // Firefox would say of a second link that it has failed, without asking anybody.
  expect(inPage).toHaveLength(0);
});

test('scripts are doubted when the part does not start, because Safari takes any answer for a script', async () => {
  bring({ tag: 'script', src: '/assets/first.js' });
  const start = vi.fn(async (): Promise<string> => 'tool');
  start.mockRejectedValueOnce(new TypeError("'text/html' is not a valid JavaScript MIME type"));
  const first = load(start, ['assets/first.js', ...files]);
  for (const file of ['tool.js', 'shared.js', 'tool.css']) link(file).onload();
  await expect(first).rejects.toThrow('MIME type');

  await expect(load(start, ['assets/first.js', ...files])).resolves.toBe('tool');
  expect(fetched.mock.calls.map(([address]) => address)).toEqual(['/assets/tool.js', '/assets/shared.js']);
  // The page keeps the script it started with, and the styles, which are what they said they were.
  expect(inPage.map(({ src, href }) => src || href)).toEqual(['/assets/first.js', '/assets/tool.css']);
});

test('a page in place of a style sheet is no style sheet, and the next time there is a new link', async () => {
  const first = load(async () => 'tool', ['assets/tool.css']);
  // What Chrome makes of it: loaded, and empty.
  link('tool.css').sheet = { cssRules: [] };
  link('tool.css').onload();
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
  link('tool.css').onload();
  await expect(second).resolves.toBe('tool');
});

test('a file that two parts share is waited for by both and fetched once', async () => {
  const [one, two] = [load(async () => 'one', ['assets/shared.js']), load(async () => 'two', ['assets/shared.js'])];
  expect(inPage).toHaveLength(1);
  link('shared.js').onload();
  await expect(Promise.all([one, two])).resolves.toEqual(['one', 'two']);
});

test('what the site itself has started with is not fetched again', async () => {
  bring({ tag: 'script', src: '/assets/index.js' });
  bring({ rel: 'stylesheet', href: '/assets/index.css' });
  await expect(load(async () => 'tool', ['assets/index.js', 'assets/index.css'])).resolves.toBe('tool');
  expect(inPage).toHaveLength(2);
});

test('what the page names for its tool is waited for like everything else, because it may still be on its way', async () => {
  bring({ rel: 'modulepreload', href: '/assets/tool.js' });
  bring({ rel: 'preload', href: '/assets/tool.css' });
  const start = vi.fn(async () => 'tool');
  const loading = load(start, ['assets/tool.js', 'assets/tool.css']);
  // Another link to the same file is what tells when it is here, and the style sheet is only now put to use.
  expect(inPage.map(({ rel }) => rel)).toEqual(['modulepreload', 'preload', 'modulepreload', 'stylesheet']);
  await settle();
  expect(start).not.toHaveBeenCalled();
  link('tool.js').onload();
  link('tool.css').onload();
  await expect(loading).resolves.toBe('tool');
});

test.each([
  ['script', 'modulepreload', 'tool.js'],
  ['style sheet', 'preload', 'tool.css'],
])('a %s that the page names and that did not come does not pass for one that is here', async (_, rel, file) => {
  bring({ rel, href: `/assets/${file}` });
  const start = vi.fn(async () => 'tool');
  const first = load(start, [`assets/${file}`]);
  link(file).onerror();
  await expect(first).rejects.toThrow(`/assets/${file}`);
  // Neither the link of the page is left nor the one that has failed.
  expect(inPage).toHaveLength(0);

  const second = load(start, [`assets/${file}`]);
  await settle();
  expect(fetched).toHaveBeenCalledExactlyOnceWith(`/assets/${file}`, { cache: 'reload' });
  if (file === 'tool.css') {
    expect(start).not.toHaveBeenCalled();
    link(file).onload();
  }
  await expect(second).resolves.toBe('tool');
});

test('a browser that does not know such links, and would never answer, is not waited for', async () => {
  knowsModuleLinks = false;
  const loading = load(async () => 'tool', files);
  link('tool.css').onload();
  await expect(loading).resolves.toBe('tool');
});

test('a part without other files starts at once', async () => {
  await expect(load(async () => 'texts')).resolves.toBe('texts');
  expect(inPage).toHaveLength(0);
});
