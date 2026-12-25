import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { loadOnce, LoadError } from '../src/loading.ts';

const FIRST_SCRIPT = '/assets/index-old.js';
const homePage = (script: string) => new Response(`<!doctype html><script type="module" crossorigin src="${script}"></script>`);

/** What the site answers when it is asked for its home page. */
let site: () => Response | Promise<Response>;
const asked = vi.fn(() => site());
/** The addresses of the scripts in the page. */
let scripts: string[];

beforeEach(() => {
  site = () => homePage(FIRST_SCRIPT);
  asked.mockClear();
  scripts = [FIRST_SCRIPT];
  vi.stubGlobal('document', { querySelector: pageScript });
  vi.stubGlobal('fetch', asked);
});
afterEach(() => void vi.unstubAllGlobals());

/** Answers for the scripts in the page: the one with a given address, or the first one. */
function pageScript(selector: string) {
  const address = /src="([^"]+)"/.exec(selector)?.[1];
  const found = scripts.find((script) => !address || script === address);
  return found ? { getAttribute: () => found } : null;
}

/** Fails with a new error each time, as browsers do when a file does not arrive. */
const missing = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
const reasonOf = (promise: Promise<unknown>) => promise.then(() => 'arrived', (error) => (error instanceof LoadError ? error.reason : error));

test('each thing is fetched once', async () => {
  const load = vi.fn(async (name: string) => `code of ${name}`);
  const get = loadOnce(load);
  expect(get('json')).toBe(get('json'));
  await expect(get('json')).resolves.toBe('code of json');
  await expect(get('diff')).resolves.toBe('code of diff');
  expect(load).toHaveBeenCalledTimes(2);
  expect(asked).not.toHaveBeenCalled();
});

test('when the site does not answer either, it is the connection', async () => {
  site = () => Promise.reject(new TypeError('Failed to fetch'));
  const load = vi.fn(missing);
  expect(await reasonOf(loadOnce(load)('json'))).toBe('offline');
  expect(load).toHaveBeenCalledTimes(1);
});

test('a home page that starts with another script is a new version of the site', async () => {
  site = () => homePage('/assets/index-new.js');
  const load = vi.fn(missing);
  expect(await reasonOf(loadOnce(load)('json'))).toBe('updated');
  // The file is gone for good. There is no use in asking for it again.
  expect(load).toHaveBeenCalledTimes(1);
});

test('a script that a browser extension has put into the page is not a version of the site', async () => {
  scripts = ['chrome-extension://abc/helper.js', FIRST_SCRIPT];
  expect(await reasonOf(loadOnce(missing)('json'))).toBe('failed');
});

test('a file that is lost once is asked for again before anybody is bothered', async () => {
  let lost = 1;
  const get = loadOnce(async () => (lost-- > 0 ? missing() : 'code'));
  await expect(get('json')).resolves.toBe('code');
});

test('a file that does not come while the site answers is neither the connection nor a new version', async () => {
  expect(await reasonOf(loadOnce(missing)('json'))).toBe('failed');
  // Whatever stands between the person and the site may answer in its place. That is no new version either.
  site = () => new Response('<h1>502 Bad Gateway</h1>', { status: 502 });
  expect(await reasonOf(loadOnce(missing)('json'))).toBe('failed');
});

test('a mistake in the code is not taken for a file that did not arrive', async () => {
  // A file that arrives and breaks as it starts gives the very same error every time it is imported.
  const mistake = new TypeError('undefined is not a function');
  await expect(loadOnce(() => Promise.reject(mistake))('json')).rejects.toBe(mistake);
});

test('trying again asks the network at once, also for what the load is made of', async () => {
  site = () => Promise.reject(new TypeError('Failed to fetch'));
  let arrives = false;
  const load = async (name: string) => (arrives ? name : missing());
  const [inner, other] = [loadOnce(load), loadOnce(load)];
  const outer = loadOnce(async (name: string) => (await Promise.all([inner(name), other(name)])).join(' and '));
  const error: LoadError = await outer('texts').then(() => null, (error) => error);
  expect(error.reason).toBe('offline');
  // Until somebody tries again, the answer stays the same: React asks the moment a load fails.
  expect(await outer('texts').then(() => null, (error) => error)).toBe(error);
  arrives = true;
  await expect(error.again()).resolves.toBe('texts and texts');
  await expect(outer('texts')).resolves.toBe('texts and texts');
});

test('a second attempt that arrives is kept, however long the first one is over', async () => {
  vi.useFakeTimers();
  try {
    site = () => Promise.reject(new TypeError('Failed to fetch'));
    let arrives = false;
    const load = vi.fn(async () => (arrives ? 'code' : missing()));
    const get = loadOnce(load);
    const error: LoadError = await get('json').then(() => null, (error) => error);
    arrives = true;
    await error.again();
    const kept = get('json');
    // The first failure is due to be forgotten in the meantime. What has arrived since must not go with it.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(get('json')).toBe(kept);
    expect(load).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
