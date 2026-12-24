const starters = new Map<string, string>();

/**
 * Where to start a module worker from, so that the page's Content-Security-Policy
 * holds in it too. A worker is what reads a stranger's file. Started straight from
 * its own file, it follows only the policy that file was served with, and a static
 * host may send none. Started from a script made in the page, it inherits the page's.
 *
 * Such a worker has no address of its own to find other files from: hand it full ones.
 */
export function underPagePolicy(workerUrl: string): string {
  let starter = starters.get(workerUrl);
  if (!starter) {
    const source = new URL(workerUrl, document.baseURI).href;
    starter = URL.createObjectURL(new Blob([`import ${JSON.stringify(source)};`], { type: 'text/javascript' }));
    starters.set(workerUrl, starter);
  }
  return starter;
}
