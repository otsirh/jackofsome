/** For how long the next one waits for work that was given up, in milliseconds. */
const LETTING_GO = 3000;

/**
 * For files that are worked on one after another. Opening one cannot be called off, and it holds its memory until it is
 * done. So the next one waits for that. But a file that has to come from iCloud first may take minutes, and once it is given
 * up, the others are not to stand still for it.
 */
export async function orGivenUp<T>(work: () => Promise<T>, signal: AbortSignal): Promise<T> {
  // It may have been given up while it waited for its turn.
  signal.throwIfAborted();
  const tooLong = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => setTimeout(() => reject(signal.reason as Error), LETTING_GO), { once: true });
  });
  const result = await Promise.race([work(), tooLong]);
  signal.throwIfAborted();
  return result;
}
