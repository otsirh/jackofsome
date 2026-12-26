/**
 * Takes the place of `service-worker.ts` in the browsers that have it, and takes itself away, with all that was kept.
 * From then on a page comes from the site as if there had never been one. `serviceWorker()` in vite-plugins.ts gives it
 * out in development, and in a build if it is told so.
 *
 * Whatever is wrong with the worker that people have, this one has to get past it. So it does nothing else.
 */
interface LastingEvent extends Event {
  waitUntil(work: Promise<unknown>): void;
}
declare const self: {
  readonly registration: ServiceWorkerRegistration;
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', listener: (event: LastingEvent) => void): void;
};

self.addEventListener('install', () => void self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(leave()));

async function leave(): Promise<void> {
  await self.registration.unregister();
  // `STORES` in service-worker.ts.
  for (const name of await caches.keys()) if (name.startsWith('jackofsome-')) await caches.delete(name);
}
