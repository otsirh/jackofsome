import { afterAwake } from './awake.ts';

/**
 * Why a file of the site itself did not arrive:
 * - `slow`: nobody knows yet. It has been asked for, there is no answer after ten seconds, and it may still come;
 * - `offline`: there is no connection;
 * - `updated`: there is a new version of the site, and the files of the one on the screen are gone;
 * - `failed`: the site answers, but the file does not come.
 */
export type LoadFailure = 'slow' | 'offline' | 'updated' | 'failed';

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

/**
 * Loads a thing when it is first asked for, and keeps it, unless told to `forget` it. See `attempt` for what happens when
 * it does not arrive.
 * `inEveryVersion` is for a file that a deploy does not take away, such as a font.
 */
export function loadOnce<K, T>(load: (key: K) => Promise<T>, { inEveryVersion = false } = {}): ((key: K) => Promise<T>) & { forget: (key: K) => void } {
  const loads = new Map<K, Promise<T>>();
  const again = (key: K) => {
    forgetFailures();
    return get(key);
  };
  const get = (key: K): Promise<T> => {
    const known = loads.get(key);
    if (known) return known;
    const loading = attempt(() => load(key), () => again(key), inEveryVersion);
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
  return Object.assign(get, { forget: (key: K) => void loads.delete(key) });
}

/**
 * Loads something made of files of the site. If one of them does not arrive, it finds out why and rejects with a
 * `LoadError`, which carries `again`. A mistake in the code comes out as it is.
 */
export async function attempt<T>(load: () => Promise<T>, again: () => Promise<unknown>, inEveryVersion = false): Promise<T> {
  try {
    return await load();
  } catch (error) {
    // A load inside this one has failed, and knows why.
    if (error instanceof LoadError) throw new LoadError(error.reason, again, { cause: error });
    const found = await whyMissing();
    const reason = found === 'updated' && inEveryVersion ? 'failed' : found;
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

/**
 * For what will be needed later, while the person is still at work. It is asked for now, and if it does not arrive,
 * again and again, ever more seldom: a browser does not notice every connection that comes back.
 * Returns the way to stop, for when nobody needs it any more.
 */
export function keepAsking(load: () => Promise<unknown>, onArrived?: () => void): () => void {
  let stopped = false;
  let pause = 5000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopWaiting = () => {
    clearTimeout(timer);
    window.removeEventListener('online', ask);
  };
  const ask = async () => {
    stopWaiting();
    try {
      await load();
    } catch (error) {
      // What has arrived and is broken stays so, however often it is asked for.
      if (stopped || !(error instanceof LoadError)) return;
      load = error.again;
      timer = setTimeout(ask, pause);
      window.addEventListener('online', ask);
      pause = Math.min(2 * pause, 60_000);
      return;
    }
    if (!stopped) onArrived?.();
  };
  void ask();
  return () => {
    stopped = true;
    stopWaiting();
  };
}

/** The script that the site starts with. It holds the names of all the others, so each version has another one. */
const FIRST_SCRIPT = /<script type="module"[^>]* src="([^"]+)"/;

/** For how many seconds the site may say nothing before that counts as no connection. */
const PATIENCE = 5;

/** Asks the site itself. A browser only knows whether there is some network, not whether it leads anywhere. */
async function whyMissing(): Promise<LoadFailure> {
  const question = new AbortController();
  const stop = afterAwake(PATIENCE, () => question.abort());
  try {
    const home = await fetch(import.meta.env.BASE_URL, { cache: 'no-store', signal: question.signal });
    const latest = FIRST_SCRIPT.exec(await home.text())?.[1];
    return latest && !document.querySelector(`script[src="${latest}"]`) ? 'updated' : 'failed';
  } catch {
    return 'offline';
  } finally {
    stop();
  }
}

/**
 * Whether something is wrong with the code, or with the browser it runs in, which may lack a function that the code
 * calls. A picture that cannot be read ends in a `DOMException` instead, so for pictures this tells the two apart. It
 * does not for a PDF, because pdf-lib ends in such an error for many a damaged file.
 */
export const isMistake = (error: unknown): boolean => error instanceof TypeError || error instanceof ReferenceError;
