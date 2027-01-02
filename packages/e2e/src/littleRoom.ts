import type { Page } from '@playwright/test';

/**
 * From the next page on there is room for no more than so many bytes of the files that the page makes. So it is in a private
 * window of Chromium: on a phone there are 40 MB for all of them together. As there, a file without room is made all the
 * same, with its size and its type, and nothing can be read from it. And what nobody has any more gives its room back only
 * when the browser looks for it. (Measured in the real one, see `blobs.ts` in the kit.)
 *
 * Without `elsewhere`, nothing can be put where a browser keeps files for a site either, as when it is told to keep nothing.
 * Returns how to change the room on the page that is open.
 */
export async function leaveRoom(page: Page, bytes: number, { elsewhere = true } = {}): Promise<(bytes: number) => Promise<void>> {
  await page.addInitScript(inPage, { bytes, elsewhere });
  return (bytes) => page.evaluate((bytes) => void Object.assign(window, { roomForFiles: bytes }), bytes);
}

function inPage({ bytes, elsewhere }: { bytes: number; elsewhere: boolean }): void {
  const all = Object.assign(window, { roomForFiles: bytes });
  const Real = window.Blob;
  /** The files that have no room. */
  const empty = new WeakSet<object>();
  /** What a file is made of is there for as long as the file is. */
  const madeOf = new WeakMap<Blob, Blob[]>();
  const addressed = new Map<string, unknown>();
  let taken = 0;
  const collected = new FinalizationRegistry<number>((size) => void (taken -= size));

  const keep = (file: Blob, parts: Blob[] = []) => {
    if (madeOf.has(file)) return;
    madeOf.set(file, parts);
    const size = file.size - parts.reduce((sum, part) => sum + part.size, 0);
    if (parts.some((part) => empty.has(part)) || taken + size > all.roomForFiles) return void empty.add(file);
    taken += size;
    collected.register(file, size);
  };

  // All the ways in which a page comes to a file that the browser makes for it.
  for (const name of ['Blob', 'File'] as const) {
    Object.assign(window, {
      [name]: new Proxy(window[name], {
        construct(target, [given, ...rest]: [Iterable<BlobPart>?, ...unknown[]], self) {
          const parts = given ? [...given] : [];
          const file = Reflect.construct(target, given ? [parts, ...rest] : [], self) as Blob;
          keep(file, parts.filter((part) => part instanceof Real));
          return file;
        },
      }),
    });
  }
  const { toBlob } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.toBlob = function (give, ...rest) {
    toBlob.call(this, (file) => {
      if (file) keep(file);
      give(file);
    }, ...rest);
  };
  const { get } = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data')!;
  Object.defineProperty(MessageEvent.prototype, 'data', {
    configurable: true,
    get() {
      const data = get!.call(this);
      // From a worker.
      if (data && Object.getPrototypeOf(data) === Object.prototype) {
        for (const value of Object.values(data)) if (value instanceof Real) keep(value);
      }
      return data;
    },
  });

  // And all those in which it gets to what is in one.
  const nothing = () => new DOMException('The requested file could not be read.', 'NotReadableError');
  const { slice, stream } = Real.prototype;
  Real.prototype.slice = function (...range) {
    const part = slice.apply(this, range);
    madeOf.set(part, [this]);
    if (empty.has(this)) empty.add(part);
    return part;
  };
  for (const name of ['arrayBuffer', 'bytes', 'text'] as const) {
    const read = Real.prototype[name] as (this: Blob) => Promise<unknown>;
    Object.assign(Real.prototype, {
      [name](this: Blob) {
        return empty.has(this) ? Promise.reject(nothing()) : read.call(this);
      },
    });
  }
  Real.prototype.stream = function () {
    return empty.has(this) ? new ReadableStream({ start: (out) => out.error(nothing()) }) : stream.call(this);
  };
  const { readAsDataURL } = FileReader.prototype;
  FileReader.prototype.readAsDataURL = function (file) {
    if (empty.has(file)) setTimeout(() => this.dispatchEvent(new ProgressEvent('error')));
    else readAsDataURL.call(this, file);
  };
  const open = window.createImageBitmap as (...given: unknown[]) => Promise<ImageBitmap>;
  Object.assign(window, {
    createImageBitmap: (source: object, ...rest: unknown[]) => (
      empty.has(source) ? Promise.reject(new DOMException('The source image could not be decoded.', 'InvalidStateError')) : open(source, ...rest)
    ),
  });
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = (file) => {
    const address = createObjectURL.call(URL, file);
    // There is nothing at such an address.
    if (empty.has(file)) revokeObjectURL.call(URL, address);
    else addressed.set(address, file);
    return address;
  };
  URL.revokeObjectURL = (address) => {
    addressed.delete(address);
    revokeObjectURL.call(URL, address);
  };

  if (!elsewhere) StorageManager.prototype.getDirectory = () => Promise.reject(new DOMException('Nothing is kept here.', 'SecurityError'));
}
