/**
 * Does something after so many seconds in which the page was awake. A laptop that was closed in the meantime, or a phone that
 * was put away, wakes up with every time limit long past, although nothing has had a chance to arrive. So this counts the
 * calls of an interval: for all that it missed, a browser makes up with a single one, and a night is one second.
 *
 * Returns the way to call it off.
 */
export function afterAwake(seconds: number, act: () => void): () => void {
  const timer = setInterval(() => {
    if (--seconds > 0) return;
    clearInterval(timer);
    act();
  }, 1000);
  return () => clearInterval(timer);
}
