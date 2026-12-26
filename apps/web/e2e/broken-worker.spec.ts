import { expect, testWithWorker as test } from '@jackofsome/e2e';
import { workerFrom } from '../vite-plugins.ts';

interface Mistake {
  code: string;
  /** What WebKit says of it. The others say nothing. */
  webkit?: RegExp;
}

/** Service workers with a mistake in them, as an earlier deploy may have left them with people. Each does as much harm as it can. */
const BROKEN: Record<string, Mistake> = {
  'fails every request': {
    code: "onfetch = (event) => event.respondWith(Promise.reject(new Error('broken')));",
    webkit: /respondWith received an error: Error: broken/,
  },
  // The worst that ours can do: it leaves no page without an answer. No browser replaces one that does.
  'keeps everybody waiting and then fails': {
    code: 'onfetch = (event) => event.respondWith(new Promise((resolve) => setTimeout(resolve, 2000, Response.error())));',
    webkit: /Response served by service worker is an error/,
  },
  'gives out an old page for good': {
    code: `
      onactivate = (event) => event.waitUntil(clients.claim().then(() => caches.open('jackofsome-broken')).then((store) => store.put('/', new Response('Old'))));
      onfetch = (event) => event.respondWith(caches.match(event.request).then((kept) => kept ?? fetch(event.request)));`,
  },
  'does not start any more': { code: "if (registration.active) throw new Error('broken'); onfetch = (event) => event.respondWith(fetch(event.request));" },
};

for (const [what, { code, webkit }] of Object.entries(BROKEN)) {
  test(`a worker that ${what} is replaced by the next deploy, with an old page still open`, async ({ page, site, host, context, browserName }) => {
    if (browserName === 'webkit' && webkit) site.expectError(webkit);
    host.replace(/^service-worker\.js$/, `oninstall = () => skipWaiting(); onactivate = (event) => event.waitUntil(clients.claim()); ${code}`);
    await site.open('/');
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');

    host.restore();
    await host.deploy();
    await page.evaluate(() => navigator.serviceWorker.addEventListener('controllerchange', () => (document.title = 'It was replaced')));
    // The browser asks for the new worker at the next visit, whatever the old one makes of that visit.
    const visit = await context.newPage();
    await visit.goto('/').catch(() => {});
    await expect(page).toHaveTitle('It was replaced', { timeout: 30_000 });
    await visit.goto('/');
    await expect(visit.getByRole('heading', { level: 1 })).toHaveText('Drop a file, get it done (1)');
    // Only the right one keeps the site. And what the broken one has left behind goes, once no page is open that knew it.
    await host.isKept(visit);
    await page.close();
    await visit.close();
    const later = await context.newPage();
    await later.goto('/');
    await expect.poll(() => host.findOlder(later)).toEqual([]);
  });
}

test('the worker can be taken away for good, with all that it has kept', async ({ page, site, host }) => {
  await site.open('/');
  await host.isKept(page);
  host.replace(/^service-worker\.js$/, await workerFrom('retired-service-worker.ts'));
  await page.goto('/json');
  await expect.poll(() => page.evaluate(async () => [await navigator.serviceWorker.getRegistration(), await caches.keys()])).toEqual([undefined, []]);
});
