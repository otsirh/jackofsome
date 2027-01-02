import factory from 'libheif-js/libheif-wasm/libheif.js';
import { toSrgb } from './displayP3.ts';
import { heicColorSpace } from './sniff.ts';

/** The first message is libheif's program, and every other one a file to decode. */
export type Message = ArrayBuffer | { id: number; bytes: ArrayBuffer };
export type Reply = { id: number; bitmap: ImageBitmap } | { id: number; error: string };

/** The parts of libheif's JavaScript layer used here, and of the one below it. The types that come with it describe only the latter. */
interface HeifImage {
  readonly handle: unknown;
  get_width(): number;
  get_height(): number;
  is_primary(): boolean;
  free(): void;
}
interface HeifDecoder {
  /** What it was given before is freed then. */
  decode(bytes: Uint8Array): HeifImage[];
}
interface Libheif {
  HeifDecoder: new () => HeifDecoder;
  heif_colorspace: { heif_colorspace_RGB: unknown };
  heif_chroma: { heif_chroma_interleaved_RGBA: unknown };
  /** The pixels of an image, or what is wrong with it. They are in one channel, and its rows can be longer than they are wide. */
  heif_js_decode_image2(handle: unknown, colors: unknown, order: unknown): Decoded | { code: unknown } | undefined;
  heif_image_release(image: unknown): void;
}
interface Decoded {
  image: unknown;
  channels: { data: Uint8Array; stride: number }[];
}

/** One decoder reads all files, one after another. Each new one would keep its file until the worker ends. */
class Program {
  private readonly libheif: Libheif;
  private readonly decoder: HeifDecoder;

  constructor(wasmBinary: ArrayBuffer) {
    // The build starts at once when it is handed the program.
    this.libheif = factory({ wasmBinary }) as unknown as Libheif;
    this.decoder = new this.libheif.HeifDecoder();
  }

  read(bytes: Uint8Array): ImageData {
    const images = this.decoder.decode(bytes);
    try {
      // A file can hold several pictures, such as the frames of a burst. One of them is the main one.
      const image = images.find((candidate) => candidate.is_primary()) ?? images[0];
      if (!image) throw new Error('libheif found no image in the file');
      return this.pixelsOf(image, heicColorSpace(bytes));
    } finally {
      for (const image of images) image.free();
    }
  }

  /**
   * Already turned the right way up: libheif applies the rotation the file asks for. Its JavaScript layer has a `display()` for
   * this. That one begins later, by itself, and if it fails on the way nobody is told. Whoever waits for the photo would wait forever.
   */
  private pixelsOf(image: HeifImage, colorSpace: PredefinedColorSpace): ImageData {
    const { libheif } = this;
    const [width, height] = [image.get_width(), image.get_height()];
    const decoded = libheif.heif_js_decode_image2(image.handle, libheif.heif_colorspace.heif_colorspace_RGB, libheif.heif_chroma.heif_chroma_interleaved_RGBA);
    if (!decoded || 'code' in decoded) throw new Error('libheif could not decode the image');
    try {
      const [{ data, stride } = { data: new Uint8Array(), stride: 0 }] = decoded.channels;
      const row = width * 4;
      // In a damaged file the image may be there, but not how large it is.
      if (row === 0 || stride < row || data.length < stride * height) throw new Error('libheif could not tell the size of the image');
      const pixels = new Uint8ClampedArray(row * height);
      for (let y = 0; y < height; y++) pixels.set(data.subarray(y * stride, y * stride + row), y * row);
      const shown = new ImageData(pixels, width, height, { colorSpace });
      // Firefox cannot be told what colors these are. It takes them for sRGB, and an iPhone photo would come out paler than it is.
      if (colorSpace === 'display-p3' && shown.colorSpace !== colorSpace) toSrgb(shown.data);
      return shown;
    } finally {
      libheif.heif_image_release(decoded.image);
    }
  }
}

let wasm: ArrayBuffer;
let program: Program | null = null;

/**
 * How often a photo is tried before it is given up. On Linux, Safari's engine runs libheif's program wrongly at times, until it is
 * started anew. In the versions of Safari 16.4, 17.4 and 18.5 one healthy photo in a hundred to a thousand did not open there at the
 * first try: the program broke off somewhere, or found no image in the file. On Macs, with both kinds of processors, the same
 * engines read 31,680 photos in a row without a mistake (2027-01-02).
 */
const TRIES = 3;

/** What is left of a program that has failed nobody knows, so the next try and the next photo get a new one. */
function read(bytes: Uint8Array, tries = TRIES): ImageData {
  try {
    return (program ??= new Program(wasm)).read(bytes);
  } catch (error) {
    program = null;
    if (tries === 1) throw error;
    return read(bytes, tries - 1);
  }
}

self.onmessage = async ({ data }: MessageEvent<Message>) => {
  if (data instanceof ArrayBuffer) {
    wasm = data;
    return;
  }
  const { id, bytes } = data;
  let reply: Reply;
  try {
    reply = { id, bitmap: await createImageBitmap(read(new Uint8Array(bytes))) };
  } catch (error) {
    reply = { id, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply, { transfer: 'bitmap' in reply ? [reply.bitmap] : [] });
};

// To the page this says that the script has arrived.
self.postMessage(null);
