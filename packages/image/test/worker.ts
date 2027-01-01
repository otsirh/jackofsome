type Listener = ((event: { data: unknown }) => void) | null;

/** A browser is done with the bytes as soon as they are written, as the standard has it. Node looks at them later, so it gets a copy. */
class Packing extends CompressionStream {
  override get writable() {
    const writer = super.writable.getWriter();
    return new WritableStream<Uint8Array<ArrayBuffer>>({ write: (bytes) => writer.write(bytes.slice()), close: () => writer.close() });
  }
}

/**
 * A worker made of a few lines, for Node. What runs in it is the real text, and what is handed over to the other side is gone
 * on this one, as in a browser. For it to get the text, `URL.createObjectURL` has to give back what it was given.
 */
export class WorkerInNode {
  onmessage: Listener = null;
  onerror: ((event: Event) => void) | null = null;
  isEnded = false;
  private readonly inside = {
    onmessage: null as Listener,
    postMessage: (data: unknown, { transfer }: StructuredSerializeOptions = {}) => {
      const handed = structuredClone(data, { transfer });
      setImmediate(() => this.onmessage?.({ data: handed }));
    },
  };
  private readonly runs: Promise<void>;

  constructor(script: Blob) {
    this.runs = script.text().then((text) => void new Function('self', 'CompressionStream', text)(this.inside, Packing));
  }
  postMessage(data: unknown, transfer: Transferable[] = []) {
    const handed = structuredClone(data, { transfer });
    void this.runs.then(() => setImmediate(() => this.isEnded || this.inside.onmessage!({ data: handed })));
  }
  terminate() {
    this.isEnded = true;
  }
}
