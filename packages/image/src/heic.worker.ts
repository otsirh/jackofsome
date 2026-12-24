import factory from 'libheif-js/libheif-wasm/libheif.js';
import { heicColorSpace } from './sniff.ts';

export interface Request {
  id: number;
  bytes: ArrayBuffer;
  /** The full address of libheif's program. The worker has none of its own to find it from. */
  wasm: string;
}
export type Reply = { id: number; bitmap: ImageBitmap } | { id: number; error: string };

/** The part of libheif's JavaScript layer used here. Its own types describe only the layer below it. */
interface HeifImage {
  get_width(): number;
  get_height(): number;
  is_primary(): boolean;
  /** Fills `target.data` with RGBA, then calls back with the target, or with null on failure. */
  display(target: { data: Uint8ClampedArray; width: number; height: number }, done: (result: unknown) => void): void;
  free(): void;
}
interface Libheif {
  HeifDecoder: new () => { decode(bytes: Uint8Array): HeifImage[] };
}

let loading: Promise<Libheif> | null = null;

/** The build starts at once when handed the program, so it is fetched first. */
function load(wasm: string): Promise<Libheif> {
  loading ??= fetch(wasm).then(async (response) => {
    if (!response.ok) throw new Error(`libheif request failed: ${response.status}`);
    return factory({ wasmBinary: await response.arrayBuffer() }) as unknown as Libheif;
  });
  // A failed download can be tried again with the next file.
  loading.catch(() => (loading = null));
  return loading;
}

async function decode(libheif: Libheif, bytes: Uint8Array): Promise<ImageBitmap> {
  const images = new libheif.HeifDecoder().decode(bytes);
  try {
    // A file can hold several pictures, such as the frames of a burst. One of them is the main one.
    const image = images.find((candidate) => candidate.is_primary()) ?? images[0];
    if (!image) throw new Error('libheif found no image in the file');
    // Already turned the right way up: libheif applies the rotation the file asks for.
    const width = image.get_width();
    const height = image.get_height();
    const data = new Uint8ClampedArray(width * height * 4);
    await new Promise<void>((resolve, reject) => {
      image.display({ data, width, height }, (result) => (result ? resolve() : reject(new Error('libheif could not decode the image'))));
    });
    return await createImageBitmap(new ImageData(data, width, height, { colorSpace: heicColorSpace(bytes) }));
  } finally {
    for (const image of images) image.free();
  }
}

self.onmessage = async ({ data: { id, bytes, wasm } }: MessageEvent<Request>) => {
  let reply: Reply;
  try {
    reply = { id, bitmap: await decode(await load(wasm), new Uint8Array(bytes)) };
  } catch (error) {
    reply = { id, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply, { transfer: 'bitmap' in reply ? [reply.bitmap] : [] });
};
