/**
 * What only Safari's engine says yes to, whatever the browser is called. That one finds a file again as a script only if it
 * was asked for as a script, and in the others nobody should ask for a script before it is here. The pages name the files of
 * their tool by the same rule, see `linksTo` in pages.ts.
 */
export const SAFARI = '(-webkit-animation)';

/** The files that are here or on their way, by address. */
const arrivals = new Map<string, Promise<void>>();
/** Those that have not come once, or have come as something else. */
const doubtful = new Set<string>();
/** The scripts that run in the page. Nobody has to ask for these any more, whatever becomes of another part that needs them. */
const running = new Set<string>();

/**
 * Fetches the files that a part of the site is made of, and starts the part when all of them are here. In the list each
 * script comes after those that it imports.
 *
 * It stands in for the code that Vite puts around every `import()` (see `wholeParts` in vite-plugins.ts). That one asks for
 * the scripts as scripts and starts the part at once. Chrome 109 and Firefox 115 write down every script that did not
 * arrive, and Safari does so to this day if another one imports it: then the tool does not open and the finished document
 * cannot be saved until the page is loaded again, however often the person tries.
 */
export async function __vitePreload<T>(start: () => Promise<T>, files: string[]): Promise<T> {
  const addresses = files.map((file) => import.meta.env.BASE_URL + file);
  const scripts = addresses.filter((address) => !isStyle(address));
  await Promise.all(addresses.map(arrival));
  try {
    // Safari does not say when a page has come in place of a script, which is what some hosts send for a missing file. That
    // shows only when the script starts. Started by itself, and not by one that imports it, it can be asked for again.
    if (isSafari()) {
      for (const address of scripts) {
        await import(/* @vite-ignore */ address);
        running.add(address);
      }
    }
    const part = await start();
    for (const address of scripts) running.add(address);
    return part;
  } catch (error) {
    for (const address of scripts) if (arrivals.has(address) && !running.has(address)) doubt(address);
    throw error;
  }
}

function arrival(address: string): Promise<void> {
  const known = arrivals.get(address);
  if (known) return known;
  // What the site itself has started with is here. What its page names for the tool, for Safari or for the others, may still
  // be on its way, or lost.
  const own = [`script[src="${address}"]`, `link[rel="modulepreload"][href="${address}"]:not([media])`, `link[rel="stylesheet"][href="${address}"]`];
  if (document.querySelector(own.join(', '))) return Promise.resolve();
  const coming = bring(address);
  arrivals.set(address, coming);
  coming.catch(() => doubt(address));
  return coming;
}

function doubt(address: string) {
  arrivals.delete(address);
  // Also that of the page, or a style sheet that has failed would count as one that the site has started with.
  for (const link of document.querySelectorAll(`link[href="${address}"]`)) link.remove();
  doubtful.add(address);
}

/**
 * Has the browser keep a file, where it finds it when the part starts. A style sheet is put to use.
 *
 * What a browser keeps of a wrong answer can outlive the page: Safari gives it again even after a reload. And what a page has
 * asked for ahead it gives to every link after that, right or wrong, until somebody asks past it. So the second time a file is
 * fetched past all that.
 */
async function bring(address: string): Promise<void> {
  const again = doubtful.has(address);
  const byItsLink = isStyle(address) || isSafari();
  if (again || !byItsLink) {
    const answer = await fetch(address, { cache: again ? 'reload' : 'default' });
    // To its end, or it would not be kept. What is in it nobody needs here. Not as a blob: if the page has named the file and
    // it is still coming from the service worker, Chromium often fails to make one, on a slow computer nearly every time.
    await answer.arrayBuffer();
    if (!answer.ok || !answer.headers.get('Content-Type')?.includes(isStyle(address) ? 'css' : 'javascript')) throw new Error(`${address} did not arrive`);
  }
  if (isStyle(address) || (byItsLink && !again)) await byLink(address);
}

function byLink(address: string): Promise<void> {
  const link = document.createElement('link');
  link.rel = isStyle(address) ? 'stylesheet' : 'preload';
  if (!isStyle(address)) link.as = 'script';
  link.crossOrigin = '';
  link.href = address;
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error(`${address} did not arrive`));
    link.onerror = fail;
    // A page in place of a style sheet is no error for Chrome, only a style sheet with nothing in it.
    link.onload = () => (link.sheet?.cssRules.length === 0 ? fail() : resolve());
    document.head.append(link);
  });
}

const isSafari = () => matchMedia(SAFARI).matches;
const isStyle = (address: string) => address.endsWith('.css');
