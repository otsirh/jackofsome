import factory from 'libheif-js/libheif-wasm/libheif.js';
import { heicColorSpace } from './sniff.ts';

/** The first message is libheif's program, and every other one a file to decode. */
export type Message = ArrayBuffer | { id: number; bytes: ArrayBuffer };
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

let program: ArrayBuffer;
let libheif: Libheif | null = null;

self.onmessage = async ({ data }: MessageEvent<Message>) => {
  if (data instanceof ArrayBuffer) {
    program = data;
    return;
  }
  const { id, bytes } = data;
  let reply: Reply;
  try {
    // The build starts at once when it is handed the program.
    libheif ??= factory({ wasmBinary: program }) as unknown as Libheif;
    reply = { id, bitmap: await decode(libheif, new Uint8Array(bytes)) };
  } catch (error) {
    reply = { id, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply, { transfer: 'bitmap' in reply ? [reply.bitmap] : [] });
};

// To the page this says that the script has arrived.
self.postMessage(null);
