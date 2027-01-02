/** Something that pdf.js reads bytes from, be they packed or not. */
interface Source {
  getBytes(): Uint8Array;
  peekByte(): number;
  reset(): void;
}

/** What it unpacks Brotli with: all of it at once, or nothing if there is a mistake in it. */
interface Brotli extends Source {
  /** What is packed. */
  stream: Source;
  readBlock(): void;
}

interface Filters {
  makeFilter(stream: Source, way: string, length: number | null, settings: unknown, ...more: unknown[]): Source;
}

/** Bytes as they are. */
type Plain = new (bytes: Uint8Array) => Source;

/**
 * Runs in the worker, behind pdf.js. It goes there as text, so it can use nothing from outside.
 *
 * With Brotli a stream has the same settings as with Flate. They say how its rows were changed so that they pack better, and with
 * Brotli pdf.js does not undo that: a picture comes out as noise, and with a list of contents the file does not open.
 *
 * And where the length of a stream counts the end of its last line, pdf.js takes that for damage, and nothing is left of the
 * stream. With Flate nobody notices, so there are many programs that count like this.
 *
 * If what a page draws is damaged, pdf.js gives up on reading what is written there, and not even a picture could take the place
 * of the page. With all other damage, and if only a part of it is damaged, it goes on without that. So here it does too.
 */
export function mendBrotli(
  Unpacked: { prototype: Brotli }, Rows: new (rows: Source, length: number | null, settings: unknown) => Source,
  Nothing: new () => Source, Bytes: Plain, { prototype: parser }: { prototype: Filters },
  { prototype: page }: { prototype: { getContentStream(): Promise<Source> } },
): void {
  const nothing = (error: unknown) => {
    console.warn(`Warning: Invalid stream: "${error}"`);
    return new Nothing();
  };

  const { makeFilter } = parser;
  parser.makeFilter = function (stream, way, length, settings, ...more) {
    const made = makeFilter.call(this, stream, way, length, settings, ...more);
    // Once pdf.js undoes it by itself, this is something else already.
    if (!settings || !(made instanceof (Unpacked as unknown as new () => Brotli))) return made;
    try {
      return new Rows(made, length, settings);
    } catch (error) {
      return nothing(error);
    }
  };

  const { readBlock } = Unpacked.prototype;
  Unpacked.prototype.readBlock = function () {
    try {
      readBlock.call(this);
    } catch (error) {
      this.stream.reset();
      const bytes = this.stream.getBytes();
      for (const count of [1, 2]) {
        if (![10, 13].includes(bytes.at(-count)!)) break;
        this.stream = new Bytes(bytes.subarray(0, -count));
        try {
          return readBlock.call(this);
        } catch {
          // Then it was not about that.
        }
      }
      throw error;
    }
  };

  const { getContentStream } = page;
  page.getContentStream = async function () {
    const stream = await getContentStream.call(this);
    try {
      stream.peekByte();
    } catch (error) {
      // Any other mistake comes again as soon as the stream is read.
      if (/^Error: Brotli error/.test(String(error))) return nothing(error);
    }
    return stream;
  };
}

/** A stream with Brotli somewhere in the ways in which it is packed. */
export interface Packed {
  bytes: Uint8Array;
  /** These ways, from the outside in, each with its settings. The last one is Brotli. */
  ways: [way: string, settings: Record<string, number>][];
  /** Whether what comes out is to be packed with Flate. */
  isForFlate: boolean;
}

/** What is in such a stream, or why that cannot be had. */
export type Unpacked = Uint8Array | 'damaged' | 'too large';

/** Unpacks all of them, each up to `most` bytes. */
export type UnpackBrotli = (streams: Packed[], most: number) => Promise<Unpacked[]>;

/**
 * Runs there as well, and does for the page what only pdf.js can: unpack Brotli. Where there is no worker the page finds the
 * same function in `pdfjsWorker`, as pdf.js itself does.
 */
export function unpackForPage(
  worker: { unpackBrotli?: UnpackBrotli }, { prototype: parser }: { prototype: Filters }, Bytes: Plain,
  Settings: new () => { set(key: string, value: number): void }, lacksRoom: (error: unknown) => boolean, globals: { Int8Array: Int8ArrayConstructor },
): void {
  const unpack = ({ bytes, ways }: Packed, most: number): Unpacked => {
    // A few bytes may hold gigabytes. pdf.js makes room for them piece by piece for as long as something comes, until the browser
    // has none left, and it cannot be told to stop. So the room that it makes is counted.
    const Room = globals.Int8Array;
    let made = 0;
    globals.Int8Array = new Proxy(Room, {
      construct(kind, given: unknown[]) {
        // All of it is there twice in the end, in pieces and as a whole.
        made += Number(given[0]) || 0;
        if (made > most * 2) throw new Error('There is more in this stream than there is room for');
        return Reflect.construct(kind, given) as Int8Array;
      },
    });
    try {
      const first: Source = new Bytes(bytes);
      return ways.reduce((stream, [way, settings], index) => {
        const said = new Settings();
        for (const [key, value] of Object.entries(settings)) said.set(key, value);
        return parser.makeFilter(stream, way, index === 0 ? bytes.length : null, said);
      }, first).getBytes();
    } catch (error) {
      if (made > most * 2) return 'too large';
      if (lacksRoom(error)) throw error;
      return 'damaged';
    } finally {
      globals.Int8Array = Room;
    }
  };
  const pack = async (bytes: Uint8Array): Promise<Uint8Array> => {
    const { readable, writable } = new CompressionStream('deflate');
    const writer = writable.getWriter();
    // When one of these fails, so does the reading below.
    writer.write(bytes as Uint8Array<ArrayBuffer>).catch(() => {});
    writer.close().catch(() => {});
    return new Uint8Array(await new Response(readable).arrayBuffer());
  };

  const unpackBrotli: UnpackBrotli = async (streams, most) => {
    const done: Unpacked[] = [];
    // One after the other: unpacked, a single picture may take a hundred megabytes.
    for (const stream of streams) {
      const plain = unpack(stream, most);
      done.push(stream.isForFlate && typeof plain !== 'string' ? await pack(plain) : plain);
    }
    return done;
  };
  worker.unpackBrotli = unpackBrotli;
  addEventListener('message', ({ data }: MessageEvent<object>) => {
    if (!('brotli' in data)) return;
    const { brotli, most } = data as { brotli: Packed[]; most: number };
    unpackBrotli(brotli, most).then(
      // pdf.js has one empty piece of memory for all that is empty, and cannot do without it.
      (unpacked) => postMessage({ unpacked }, { transfer: unpacked.flatMap((one) => (typeof one !== 'string' && one.length > 0 ? [one.buffer] : [])) }),
      (failure: unknown) => postMessage({ failure }),
    );
  });
}
