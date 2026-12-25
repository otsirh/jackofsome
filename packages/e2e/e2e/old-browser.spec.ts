import { ageBrowser, expect, test } from '../src/index.ts';
import { MISSING, type Missing } from '../src/oldBrowser.ts';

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
