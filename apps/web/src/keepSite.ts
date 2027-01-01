import type { Lang } from '@jackofsome/kit';

/** The language that the page is in, once it is shown. */
let language: Lang | undefined;

/**
 * Has the site kept in the browser, with its texts in this language, so that from now on it also opens and works without
 * a connection. `service-worker.ts` does the work. Call it when the page is there and has all that it needs itself.
 */
export function keepSite(lang: Lang): void {
  // Some browsers have none in a private window, and all of them have none at an address without https.
  const workers = import.meta.env.KEEPS_SITE && navigator.serviceWorker;
  // Whoever has asked their browser to save data does not want to pay for tools that they may never open.
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (!workers || connection?.saveData) return;

  const tell = () => workers.controller?.postMessage(language);
  const isFirst = !language;
  language = lang;
  if (!isFirst) return tell();
  // On the first visit there is no worker yet, and after a deploy a new one comes, with other files to fetch.
  workers.addEventListener('controllerchange', tell);
  const start = async () => {
    tell();
    try {
      await workers.register(`${import.meta.env.BASE_URL}service-worker.js`);
    } catch {
      // Some browsers let a page store nothing, by the wish of whoever uses them. Or an extension has put something of its own in
      // this place, which gives back no promise, or fails at once. The site then works as it did before.
    }
  };
  if (document.readyState === 'complete') void start();
  else addEventListener('load', () => void start(), { once: true });
}
