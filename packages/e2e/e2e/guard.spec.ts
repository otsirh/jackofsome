import { expect, png, test } from '@jackofsome/e2e';
import { Guard } from '../src/guard.ts';

/** A page with no policy of its own, where a request to another address really goes out. */
const FREE = '/without-a-policy';
const ELSEWHERE = 'https://elsewhere.test/';

test.beforeEach(async ({ page }) => {
  await page.route(`**${FREE}`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Free</title>' }));
  // Nothing here ever reaches the network.
  await page.route(`${ELSEWHERE}**`, (route) => route.fulfill({ body: 'x', headers: { 'access-control-allow-origin': '*' } }));
});

test('the guard sees whatever goes wrong on a page', async ({ page, site }) => {
  await page.route('**/worker.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'postMessage(1)' }));
  await site.open('/');
  site.expectError(/^Uncaught error: .*boom/);
  site.expectError(/^Uncaught error: .*broken promise/);
  // In the same words in every browser.
  site.expectError(/^console\.error: Error: password, because of TypeError: inner$/);
  site.expectError(/^console\.error: plain words {"a":1}$/);
  site.expectError(/^Content-Security-Policy: stopped https:\/\/elsewhere\.test\/fetch \(connect-src\)/);
  site.expectError(/^Content-Security-Policy: stopped https:\/\/elsewhere\.test\/picture \(img-src\)/);
  // What else the browsers say of these two, each in its own way.
  site.expectError(/elsewhere\.test/);
  site.expectError(/^Worker without the policy of the page: http:.*\/worker\.js$/);
  site.expectError(/^Missing file: http:.*\/tool-assets\/nothing\.wasm$/);
  site.expectError(/^Downloaded without being asked for: surprise\.txt$/);

  // Before the rest, because in some browsers a download starts out as if the page was going elsewhere.
  const saved = page.waitForEvent('download');
  await page.evaluate(() => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['x']));
    link.download = 'surprise.txt';
    link.click();
  });
  await saved;
  await page.evaluate(async (elsewhere) => {
    setTimeout(() => {
      throw new RangeError('boom');
    });
    void Promise.reject(new Error('broken promise'));

    class Failure extends Error {}
    console.error(new Failure('password', { cause: new TypeError('inner') }));
    console.error('plain words', { a: 1 });

    new Image().src = `${elsewhere}picture`;
    await fetch(`${elsewhere}fetch`).catch(() => {});
    await new Promise((resolve) => (new Worker('/worker.js').onmessage = resolve));
    await fetch('/tool-assets/nothing.wasm');
  }, ELSEWHERE);
});

test('the guard sees whatever goes wrong in a worker', async ({ page, site }) => {
  await site.open('/');
  site.expectError(/^console\.error: Error: said in the worker$/);
  site.expectError(/thrown in the worker/);
  site.expectError(/promised in the worker/);
  site.expectError(/^Content-Security-Policy: stopped https:\/\/elsewhere\.test\/from-worker \(connect-src\)/);
  site.expectError(/elsewhere\.test/);
  const [worker] = await Promise.all([
    page.waitForEvent('worker'),
    page.evaluate(() => {
      const source = `
        console.error(new Error('said in the worker'));
        void Promise.reject(new Error('promised in the worker'));
        setTimeout(() => { throw new Error('thrown in the worker'); });`;
      new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })), { type: 'module' });
    }),
  ]);
  await worker.evaluate((address) => fetch(address).then(() => {}, () => {}), `${ELSEWHERE}from-worker`);
});

test('the guard sees a request that no policy stops, from the page and from a worker', async ({ page, site }) => {
  await page.goto(FREE);
  site.expectError(/^Request to another address: GET https:\/\/elsewhere\.test\/from-page$/);
  site.expectError(/^Request to another address: GET https:\/\/elsewhere\.test\/from-worker$/);
  await page.evaluate(async (elsewhere) => {
    await fetch(`${elsewhere}from-page`);
    const source = `fetch('${elsewhere}from-worker').then(() => postMessage('done'))`;
    const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })), { type: 'module' });
    await new Promise((resolve) => (worker.onmessage = resolve));
  }, ELSEWHERE);
});

test('the guard has nothing to say about files, blobs and data of the page itself', async ({ page, site }) => {
  await site.open('/');
  await page.evaluate(async () => {
    await fetch('data:text/plain,x');
    await fetch(URL.createObjectURL(new Blob(['x'])));
    await fetch('/icon.svg');
    // The site asks for its first page when a file does not come, to find out why.
    await fetch('/');
    console.warn('only a warning');
  });
});

test('the guard has nothing to say about a page that is left while it is still loading', async ({ page, site, browserName }) => {
  await page.route('**/assets/ResizeTool-*.js', () => {});
  const startLoading = async () => {
    await page.goto('/resize');
    await expect(page.getByText('Loading…')).toBeVisible();
  };
  await startLoading();
  await site.open('/');

  // And if the next page takes its time. In Safari the one before it has by then given up on its files, and says so.
  await startLoading();
  const complaint = browserName === 'webkit' ? page.waitForEvent('console', (message) => message.type() === 'error') : null;
  await page.route('**/diff', async (route) => {
    await complaint;
    await route.continue();
  });
  await site.open('/diff');
});

test('nor about a font that is still on its way then, of which Firefox speaks as if it was lost', async ({ page, site }) => {
  await page.route(/\.woff2$/, () => {}, { times: 1 });
  const asked = page.waitForRequest(/\.woff2$/);
  await page.goto('/', { waitUntil: 'commit' });
  await asked;
  await site.open('/diff');
});

test('the guard sees what a page tries to send while it is being left', async ({ page, site }) => {
  await site.open('/');
  site.expectError(/^Content-Security-Policy: stopped https:\/\/elsewhere\.test\/goodbye \(connect-src\)/);
  site.expectError(/elsewhere\.test/);
  const attempt = page.waitForEvent('console', (message) => message.text().includes('goodbye'));
  await page.route('**/diff', async (route) => {
    await attempt;
    await route.continue();
  });
  await page.evaluate((address) => {
    location.href = '/diff';
    setTimeout(() => void fetch(address).catch(() => {}), 50);
  }, `${ELSEWHERE}goodbye`);
  await expect(page).toHaveTitle('Compare texts · jackofsome');
});

test('the guard sees whatever a page leaves in the browser, wherever that is', async ({ page, site }) => {
  await site.open('/');
  const left = await page.evaluate(async () => {
    localStorage.setItem('draft', 'Maria Petrova');
    localStorage.setItem('jackofsome:json:text', '{"a":1}');
    // The names are known, but nothing else may stand there.
    localStorage.setItem('jackofsome:shell:lang', 'contract.pdf');
    localStorage.setItem('jackofsome:resize:form', '{"bytes":"200","unit":"kb","name":"contract.pdf"}');
    localStorage.setItem('jackofsome:pdf-compress:form', '{"bytes":"Maria Petrova","unit":"kb"}');
    localStorage.setItem('jackofsome:pdf-sign:signature', '{"src":"Maria Petrova"}');
    sessionStorage.setItem('draft', 'Maria Petrova');
    document.cookie = 'draft=Maria';
    // A browser may have none of the other places for a page in a test. Then nothing can be left there.
    const wasLeft = (act: () => Promise<unknown>) => act().then(() => true, () => false);
    return {
      indexedDB: 'databases' in indexedDB && await wasLeft(() => new Promise((resolve, reject) => {
        Object.assign(indexedDB.open('drafts'), { onsuccess: resolve, onerror: reject });
      })),
      caches: await wasLeft(() => caches.open('drafts')),
      'private files': await wasLeft(async () => (await navigator.storage.getDirectory()).getDirectoryHandle('drafts', { create: true })),
    };
  });
  for (const name of ['draft: Maria Petrova', 'jackofsome:json:text', 'jackofsome:shell:lang', 'jackofsome:resize:form', 'jackofsome:pdf-compress:form', 'jackofsome:pdf-sign:signature']) {
    site.expectError(new RegExp(`^Kept in the browser: localStorage, ${name}`));
  }
  site.expectError(/^Kept in the browser: sessionStorage, draft: Maria Petrova$/);
  site.expectError(/^Kept in the browser: cookies, draft=Maria/);
  for (const [place, wasLeft] of Object.entries(left)) if (wasLeft) site.expectError(new RegExp(`^Kept in the browser: ${place}, drafts`));
});

test('the guard has nothing to say about what the site keeps and the README names, nor about what the test has put there', async ({ page, site }) => {
  const src = `data:image/png;base64,${Buffer.from(png('signature.png', 20, 8, '#000000').bytes).toString('base64')}`;
  await site.open('/resize', { lang: 'bg', storage: { 'jackofsome:pdf-sign:signature': JSON.stringify({ src, width: 20, height: 8 }), 'jackofsome:pdf-compress:form': 'damaged' } });
  await page.getByRole('textbox').first().fill('200 КБ');
  await site.chooseLanguage('ar');
  const kept = await page.evaluate(() => Object.keys(localStorage).sort());
  expect(kept).toEqual(['jackofsome:pdf-compress:form', 'jackofsome:pdf-sign:signature', 'jackofsome:resize:form', 'jackofsome:shell:lang']);
  // What another site keeps is its own, and a page that has gone keeps nothing.
  const elsewhere = await page.context().newPage();
  await elsewhere.route(`${ELSEWHERE}**`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Elsewhere</title>' }));
  site.expectError(/^Request to another address: GET https:\/\/elsewhere\.test\/$/);
  await elsewhere.goto(ELSEWHERE);
  await elsewhere.evaluate(() => localStorage.setItem('draft', 'x'));
  await (await page.context().newPage()).close();
});

test('the guard tells what a test expects from what it does not', async ({ browser, baseURL }) => {
  const context = await browser.newContext();
  const guard = await Guard.watch(context, baseURL!);
  const page = await context.newPage();
  guard.expect(/expected/);
  guard.expect(/never comes/);
  await page.evaluate(() => {
    console.error('expected');
    console.error('surprising');
  });
  expect(await guard.unexpected()).toEqual(['console.error: surprising']);
  expect(await guard.missing()).toEqual(['/never comes/']);
  await context.close();
});

test('a test may end while a file that it holds back is still on its way', async ({ page, site }) => {
  await site.open('/');
  await page.route('**/icon.svg?held', async (route) => {
    await new Promise((resolve) => void page.once('close', resolve));
    // By now there is no page any more, and this fails.
    await route.fetch();
  });
  const asked = page.waitForRequest('**/icon.svg?held');
  await page.evaluate(() => void fetch('/icon.svg?held').catch(() => {}));
  await asked;
});

// That the tests below fail, and are meant to, is what shows that nobody has to ask for the guard.
test.fail('a test fails when something goes wrong that it does not expect', async ({ page }) => {
  await page.evaluate(() => console.error('surprising'));
});

test.describe(() => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'It waits a while for the error, and has nothing to do with the browser');

  test.fail('a test fails when what it expects never comes', async ({ site }) => {
    site.expectError(/never comes/);
  });
});
