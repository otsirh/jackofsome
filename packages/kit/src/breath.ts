/**
 * A moment for the page to draw where the work has got to, and to take a click. Not a timer:
 * in a tab that is not looked at a timer waits a second, and a message does not.
 */
export function breath(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

/** For work in many small steps: what this gives is called after each of them, and lets the page breathe before anybody notices that it stands still. */
export function breaths(): () => Promise<void> {
  let last = performance.now();
  return async () => {
    if (performance.now() - last < 50) return;
    await breath();
    last = performance.now();
  };
}
