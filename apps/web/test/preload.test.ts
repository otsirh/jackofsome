import { beforeEach, expect, test, vi } from 'vitest';

/** The few parts of a page that the code under test touches. */
class Link {
  rel = '';
  href = '';
  crossOrigin: string | null = null;
  sheet: { cssRules: object[] } | null = null;
  onload = () => {};
  onerror = () => {};
  relList = { supports: () => knowsModuleLinks };
  remove() {
    inPage.splice(inPage.indexOf(this), 1);
  }
}

let inPage: Link[];
let knowsModuleLinks: boolean;
let load: typeof import('../src/preload.ts').__vitePreload;
/** What the host answers when a script is asked for past the caches. */
let answer: () => Response;
const fetched = vi.fn(async (_address: string, _options: RequestInit) => answer());
const script = () => new Response('export {};', { headers: { 'Content-Type': 'text/javascript' } });
const homePage = () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

beforeEach(async () => {
  inPage = [];
  knowsModuleLinks = true;
  answer = script;
  fetched.mockClear();
  vi.stubGlobal('fetch', fetched);
  vi.stubGlobal('document', {
    createElement: () => new Link(),
    querySelector: (selector: string) => inPage.find((link) => selector.includes(`"${link.href}"`)) ?? null,
    head: { append: (link: Link) => inPage.push(link) },
  });
  // Each test starts as a page that has loaded nothing yet.
  vi.resetModules();
  ({ __vitePreload: load } = await import('../src/preload.ts'));
});

const link = (file: string) => inPage.find((link) => link.href === `/assets/${file}`)!;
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

  answer = script;
  await expect(load(start, ['assets/tool.js'])).resolves.toBe('tool');
  expect(fetched).toHaveBeenCalledTimes(3);
  expect(fetched).toHaveBeenLastCalledWith('/assets/tool.js', { cache: 'reload' });
  // Firefox would say of a second link that it has failed, without asking anybody.
  expect(inPage).toHaveLength(0);
});

test('scripts are doubted when the part does not start, because Safari takes any answer for a script', async () => {
  inPage.push(Object.assign(new Link(), { href: '/assets/first.js' }));
  const start = vi.fn(async (): Promise<string> => 'tool');
  start.mockRejectedValueOnce(new TypeError("'text/html' is not a valid JavaScript MIME type"));
  const first = load(start, ['assets/first.js', ...files]);
  for (const file of ['tool.js', 'shared.js', 'tool.css']) link(file).onload();
  await expect(first).rejects.toThrow('MIME type');

  await expect(load(start, ['assets/first.js', ...files])).resolves.toBe('tool');
  expect(fetched.mock.calls.map(([address]) => address)).toEqual(['/assets/tool.js', '/assets/shared.js']);
  // The page keeps its own files, and the styles, which are what they said they were.
  expect(inPage.map(({ href }) => href)).toEqual(['/assets/first.js', '/assets/tool.css']);
});

test('a page in place of a style sheet is no style sheet, and the next time there is a new link', async () => {
  const first = load(async () => 'tool', ['assets/tool.css']);
  // What Chrome makes of it: loaded, and empty.
  link('tool.css').sheet = { cssRules: [] };
  link('tool.css').onload();
  await expect(first).rejects.toThrow('/assets/tool.css');
  expect(inPage).toHaveLength(0);

  const second = load(async () => 'tool', ['assets/tool.css']);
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

test('what the page itself has brought is not fetched again', async () => {
  inPage.push(Object.assign(new Link(), { href: '/assets/shared.js' }));
  await expect(load(async () => 'tool', ['assets/shared.js'])).resolves.toBe('tool');
  expect(inPage).toHaveLength(1);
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
