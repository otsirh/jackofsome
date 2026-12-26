/** The files that are here or on their way, by address. */
const arrivals = new Map<string, Promise<void>>();
/** Those that have not come once, or have come as something else. */
const doubtful = new Set<string>();

/**
 * Fetches the files that a part of the site is made of, and starts the part when all of them are here.
 *
 * It stands in for the code that Vite puts around every `import()` (see `wholeParts` in vite-plugins.ts). That one asks
 * for the same files but starts the part at once. If then a file does not arrive that another one imports, Safari
 * remembers it until the page is loaded again: the tool does not open and the finished document cannot be saved,
 * however often the person tries.
 */
export async function __vitePreload<T>(start: () => Promise<T>, files: string[] = []): Promise<T> {
  const addresses = files.map((file) => import.meta.env.BASE_URL + file);
  await Promise.all(addresses.map(arrival));
  try {
    return await start();
  } catch (error) {
    // Safari does not say when a page has come in place of a script, which is what some hosts send for a missing file.
    for (const address of addresses) if (arrivals.has(address) && !isStyle(address)) doubt(address);
    throw error;
  }
}

function arrival(address: string): Promise<void> {
  const known = arrivals.get(address);
  if (known) return known;
  // What the site itself has started with is here. What its page names for the tool may still be on its way, or lost. A
  // second link to the same file waits along with the first, and does not ask for it twice.
  if (document.querySelector(`script[src="${address}"], link[rel="stylesheet"][href="${address}"]`)) return Promise.resolve();
  const coming = doubtful.has(address) ? pastCaches(address) : byLink(address);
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

function byLink(address: string): Promise<void> {
  const link = document.createElement('link');
  link.rel = isStyle(address) ? 'stylesheet' : 'modulepreload';
  link.crossOrigin = '';
  link.href = address;
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error(`${address} did not arrive`));
    link.onerror = fail;
    // A page in place of a style sheet is no error for Chrome, only a style sheet with nothing in it.
    link.onload = () => (link.sheet?.cssRules.length === 0 ? fail() : resolve());
    // Safari before 17 says nothing about scripts.
    if (!isStyle(address) && !link.relList.supports('modulepreload')) resolve();
    document.head.append(link);
  });
}

/**
 * What a browser keeps of a wrong answer can outlive the page: Safari gives it again even after a reload. And what a page
 * has asked for ahead it gives to every link after that, right or wrong, until somebody asks past it.
 */
async function pastCaches(address: string): Promise<void> {
  const answer = await fetch(address, { cache: 'reload' });
  await answer.blob();
  if (!answer.ok || !answer.headers.get('Content-Type')?.includes(isStyle(address) ? 'css' : 'javascript')) throw new Error(`${address} did not arrive`);
  if (isStyle(address)) await byLink(address);
}

const isStyle = (address: string) => address.endsWith('.css');
