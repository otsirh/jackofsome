/** Milliseconds. As long as this the page may stand still before somebody notices. */
const STILL = 50;

let last = 0;

/**
 * A moment for the page to draw where the work has got to, and to take a click, unless it has just had one. So this may be
 * called after every small step. All work shares one clock, since many short pieces hold the page still as well as a long one.
 *
 * Not a timer: in a tab that is not looked at a timer waits a second, and a message does not.
 */
export async function breathe(): Promise<void> {
  if (performance.now() - last < STILL) return;
  await new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
  last = performance.now();
}
