import factory from 'libheif-js/libheif-wasm/libheif.js';
import { toSrgb } from './displayP3.ts';
import { showSignal, type Channel } from './signal.ts';
import { heicColorSpace, heicSignal } from './sniff.ts';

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
  heif_chroma: { heif_chroma_interleaved_RGBA: unknown; heif_chroma_444: unknown };
  /**
   * The pixels of an image, or what is wrong with it. They are in one channel, with eight bits for each color, or else red,
   * green and blue are in a channel each, with as many bits as the file has. Rows can be longer than they are wide.
   */
  heif_js_decode_image2(handle: unknown, colors: unknown, order: unknown): { image: unknown; channels: Channel[] } | { code: unknown } | undefined;
  heif_image_release(image: unknown): void;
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
      return this.pixelsOf(image, bytes);
    } finally {
      for (const image of images) image.free();
    }
  }

  /**
   * Already turned the right way up: libheif applies the rotation the file asks for. Its JavaScript layer has a `display()` for
   * this. That one begins later, by itself, and if it fails on the way nobody is told. Whoever waits for the photo would wait forever.
   */
  private pixelsOf(image: HeifImage, bytes: Uint8Array): ImageData {
    const { libheif } = this;
    const [width, height] = [image.get_width(), image.get_height()];
    const signal = heicSignal(bytes);
    const { heif_chroma_444: apart, heif_chroma_interleaved_RGBA: together } = libheif.heif_chroma;
    const decoded = libheif.heif_js_decode_image2(image.handle, libheif.heif_colorspace.heif_colorspace_RGB, signal ? apart : together);
    if (!decoded || 'code' in decoded) throw new Error('libheif could not decode the image');
    try {
      const { channels } = decoded;
      const isWhole = ({ data, stride, bits_per_pixel: bits }: Channel) => stride >= width * (signal ? Math.ceil(bits / 8) : 4) && data.length >= stride * height;
      // In a damaged file the image may be there, but not how large it is.
      if (width === 0 || channels.length < (signal ? 3 : 1) || !channels.every(isWhole)) throw new Error('libheif could not tell the size of the image');
      const colorSpace = signal ? 'display-p3' : heicColorSpace(bytes);
      const shown = new ImageData(new Uint8ClampedArray(width * height * 4), width, height, { colorSpace });
      // Firefox cannot be told what colors these are. It takes them for sRGB, and an iPhone photo would come out paler than it is.
      const isTold = shown.colorSpace === colorSpace;
      if (signal) {
        showSignal(signal, channels, shown, isTold ? 'display-p3' : 'srgb');
      } else {
        const { data, stride } = channels[0]!;
        for (let y = 0; y < height; y++) shown.data.set(data.subarray(y * stride, y * stride + width * 4), y * width * 4);
        if (colorSpace === 'display-p3' && !isTold) toSrgb(shown.data);
      }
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
