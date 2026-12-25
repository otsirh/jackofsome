/**
 * Why a file of the site itself did not arrive:
 * - `offline`: there is no connection;
 * - `updated`: there is a new version of the site, and the files of the one on the screen are gone;
 * - `failed`: the site answers, but the file does not come.
 */
export type LoadFailure = 'offline' | 'updated' | 'failed';

export class LoadError extends Error {
  /** `again` asks for the same thing once more. */
  constructor(readonly reason: LoadFailure, readonly again: () => Promise<unknown>, options?: ErrorOptions) {
    super(reason, options);
  }
}

const RETRY_AFTER = 3000;
/** Loads that failed, each as the way to forget it. */
const failures = new Set<() => void>();

/** For when a person tries again: what failed a moment ago is no answer to that. */
export function forgetFailures(): void {
  for (const forget of failures) forget();
}

/** Loads a thing when it is first asked for, and keeps it. See `attempt` for what happens when it does not arrive. */
export function loadOnce<K, T>(load: (key: K) => Promise<T>): (key: K) => Promise<T> {
  const loads = new Map<K, Promise<T>>();
  const again = (key: K) => {
    forgetFailures();
    return get(key);
  };
  const get = (key: K): Promise<T> => {
    const known = loads.get(key);
    if (known) return known;
    const loading = attempt(() => load(key), () => again(key));
    loads.set(key, loading);
    // A load that failed is forgotten, so that a later visit tries again. Not at once:
    // React asks again the moment a load fails, and would go round in circles.
    const forget = () => {
      failures.delete(forget);
      if (loads.get(key) === loading) loads.delete(key);
    };
    // `use()` looks for these two fields. Without them it takes even what has long been here for something that is still
    // to come, and a dialog that opens in the middle of the work has the whole tool off the screen for a moment.
    loading.then((value) => Object.assign(loading, { status: 'fulfilled', value }), () => {
      failures.add(forget);
      setTimeout(forget, RETRY_AFTER);
    });
    return loading;
  };
  return get;
}

/**
 * Loads something made of files of the site. If one of them does not arrive, it finds out why and rejects with a
 * `LoadError`, which carries `again`. A mistake in the code comes out as it is.
 */
export async function attempt<T>(load: () => Promise<T>, again: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    // A load inside this one has failed, and knows why.
    if (error instanceof LoadError) throw new LoadError(error.reason, again, { cause: error });
    const reason = await whyMissing();
    if (reason === 'failed') {
      try {
        // The site answers, so whatever got lost on the way may well arrive now.
        return await load();
      } catch (second) {
        // Not an error like the first one but the first one itself: the file is here, and breaks when it starts.
        if (second === error) throw error;
      }
    }
    throw new LoadError(reason, again, { cause: error });
  }
}

/** The script that the site starts with. It holds the names of all the others, so each version has another one. */
const FIRST_SCRIPT = /<script type="module"[^>]* src="([^"]+)"/;

/** Asks the site itself. A browser only knows whether there is some network, not whether it leads anywhere. */
async function whyMissing(): Promise<LoadFailure> {
  try {
    const home = await fetch(import.meta.env.BASE_URL, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    const latest = FIRST_SCRIPT.exec(await home.text())?.[1];
    return latest && !document.querySelector(`script[src="${latest}"]`) ? 'updated' : 'failed';
  } catch {
    return 'offline';
  }
}
