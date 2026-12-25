/**
 * Stand-ins for two functions that pdf.js calls and that Chrome has since version 119, Firefox since 122 and Safari
 * since 17.4. The build of pdf.js for older browsers brings its own for others, and not for these. They do what the
 * standard says, and what a browser has is never replaced.
 *
 * Its editor and its own way of saving a file call more that is new, such as `AbortSignal.any()` and `toSpliced()`. No
 * tool uses them.
 *
 * To be imported before pdf.js. Its worker has functions of its own, and gets the stand-ins from `standIns.worker.ts`.
 */

/** Whether this browser lacked one of them. Then its workers do as well. */
export let wereNeeded = false;

add(Promise, {
  withResolvers(this: PromiseConstructor) {
    let resolve: unknown;
    let reject: unknown;
    const promise = new this((...settle) => {
      [resolve, reject] = settle;
    });
    return { promise, resolve, reject };
  },
});

add(ArrayBuffer.prototype, {
  transferToFixedLength(this: ArrayBuffer, length = this.byteLength) {
    const result = new ArrayBuffer(length);
    new Uint8Array(result).set(new Uint8Array(ArrayBuffer.prototype.slice.call(this, 0, result.byteLength)));
    // Handed over to nobody. Without this the bytes would still be in the old buffer too.
    structuredClone(null, { transfer: [this] });
    return result;
  },
});

function add(place: object, standIns: Record<string, unknown>): void {
  for (const [name, value] of Object.entries(standIns)) {
    if (name in place) continue;
    Object.defineProperty(place, name, { value, writable: true, configurable: true });
    wereNeeded = true;
  }
}
