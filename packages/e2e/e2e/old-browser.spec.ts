import { ageBrowser, expect, loseFiles, test } from '../src/index.ts';
import { MISSING, MISSING_SELECTORS, type Missing } from '../src/oldBrowser.ts';

test.beforeEach(({}, { project }) => test.skip(project.name === 'chrome109', 'It is old already, and has nothing to take away'));

/** Runs in the page, and in a worker. Returns what is there of these functions. */
function lookFor(functions: Missing): string[] {
  const find = (path: string) => path.split('.').reduce<unknown>((place, name) => place && Reflect.get(Object(place), name), globalThis);
  return functions
    .filter(([where, name]) => ((name.startsWith('Symbol.') ? find(name) : name) as PropertyKey) in Object(find(where) ?? {}))
    .map(([where, name]) => `${where}.${name}`);
}

test('an old browser has nothing of what came later, in the page and in its workers', async ({ page, site, browserName }) => {
  await site.open('/');
  // Whatever is not here now is misspelled on the list. Other browsers do not have all of it on every system.
  if (browserName === 'chromium') expect(await page.evaluate(lookFor, MISSING)).toEqual(MISSING.map(([where, name]) => `${where}.${name}`));

  await ageBrowser(page);
  await site.open('/');
  expect(await page.evaluate(lookFor, MISSING)).toEqual([]);
  const inWorker = await page.evaluate((source) => {
    const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })), { type: 'module' });
    return new Promise((resolve) => (worker.onmessage = ({ data }) => resolve(data)));
  }, `postMessage((${lookFor})(${JSON.stringify(MISSING)}))`);
  expect(inWorker).toEqual([]);
});

for (const instead of ['no answer', 'the home page'] as const) {
  test(`an old browser does not ask again for a script that has not come, until the page is loaded anew: ${instead}`, async ({ page, site, browserName }) => {
    // Chromium has words of its own for a file that has not come, and every browser for a page in place of a script.
    if (browserName === 'chromium' || instead === 'the home page') site.expectError(/late\.js|Failed to load|MIME type/);
    await page.route('**/late.js', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
    await ageBrowser(page);
    await site.open('/');
    const isThere = () => page.evaluate(() => import(`${location.origin}/late.js`).then(() => true, () => false));
    const bringBack = await loseFiles(page, /\/late\.js$/, instead);
    expect(await isThere()).toBe(false);
    bringBack();
    expect(await isThere()).toBe(browserName === 'webkit');
    expect(await page.evaluate(async () => (await fetch('/late.js')).ok)).toBe(true);
    expect(await isThere()).toBe(browserName === 'webkit');
    await page.reload();
    expect(await isThere()).toBe(true);
  });
}

test('a script that was still on its way when an old browser left the page is there for the next one', async ({ page, site }) => {
  let comes = false;
  await page.route('**/late.js', (route) => comes && route.fulfill({ contentType: 'text/javascript', body: '' }));
  await ageBrowser(page);
  await site.open('/');
  await Promise.all([
    page.waitForRequest('**/late.js'),
    page.evaluate(() => void import(`${location.origin}/late.js`).catch(() => {})),
  ]);
  await page.reload();
  comes = true;
  expect(await page.evaluate(() => import(`${location.origin}/late.js`).then(() => true, () => false))).toBe(true);
});

test('an old browser goes by what the styles have for it', async ({ page, site }) => {
  const plain = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--plain'));
  await site.open('/');
  expect(await plain()).toBe('');
  await ageBrowser(page);
  await site.open('/');
  expect(await plain()).not.toBe('');
});

/** Runs in the page. Returns those that it can look for. */
const readable = (selectors: string[]): string[] => selectors.filter((selector) => {
  try {
    document.querySelector(selector);
    return document.body.matches(selector) || document.body.closest(selector) || true;
  } catch {
    return false;
  }
});

test('an old browser gives up on a selector that came later', async ({ page, site }) => {
  const selectors = MISSING_SELECTORS.map(({ selector }) => selector);
  await site.open('/');
  expect(await page.evaluate(readable, selectors)).toEqual(selectors);
  await ageBrowser(page);
  await site.open('/');
  expect(await page.evaluate(readable, [...selectors, 'main :is(a, button)'])).toEqual(['main :is(a, button)']);
});
