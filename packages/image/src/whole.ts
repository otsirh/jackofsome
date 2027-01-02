import { inParts, readBytes, wholeBlob } from '@jackofsome/kit';
import { hideGainMap } from './gainMap.ts';
import { contentEnd, wholeJpeg } from './jpeg.ts';
import { afterGifPieces, gifColors, heicSignal, heifLengths, isHdr, isHeic, letters } from './sniff.ts';

/** What a file lacks: some of its picture, or only something after that, which some browsers ask for and others do not. */
type Lack = 'picture' | 'rest' | null;

/**
 * Finds out from the file itself whether it was cut off, as by a download or a copy that stopped half-way.
 * Browsers cannot be asked: one refuses such a file, another shows white or black where the picture is
 * missing, and in Safari all of it may come out black. A JPEG that lacks nothing but its end gets that.
 * Where the file does not tell, it is taken to be whole.
 *
 * The file that comes back is the one to give to a browser. It is the same one whenever it can be, for the browser to read
 * from the disk. A photo with a gain map is a copy that says nothing of it. `isHdr` is a HEIC from a camera for HDR.
 */
export async function inspect(file: Blob): Promise<{ file: Blob; lacks: Lack; isHdr?: boolean }> {
  const bytes = await readBytes(file);
  const view = new DataView(bytes.buffer);
  const changed = (to: Uint8Array) => wholeBlob([to as Uint8Array<ArrayBuffer>], file.type);
  if (bytes.length < 16) return { file, lacks: null };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const whole = wholeJpeg(bytes);
    if (!whole) return { file, lacks: 'picture' };
    return { file: hideGainMap(whole) || whole !== bytes ? await changed(whole) : file, lacks: null };
  }
  const start = letters(view, 0);
  if (start === '\x89PNG') return { file, lacks: await lackOfPng(bytes, view) };
  if (start === 'GIF8') return { file, lacks: lackOfGif(bytes, view) };
  if (start.startsWith('BM')) return { file, lacks: lackOfBmp(view) };
  if (start === 'RIFF' && letters(view, 8) === 'WEBP') return { file, lacks: lackOfWebp(view) };
  // Neither the pictures in these files nor their tiles ever end in more than a few zeros. So many mean that the rest was never written.
  const written = Math.min(bytes.length, contentEnd(bytes) + 16);
  const lengths = heifLengths(bytes, written);
  return {
    file: hideGainMap(bytes) ? await changed(bytes) : file,
    lacks: !lengths || lengths.all <= written ? null : lengths.picture > written ? 'picture' : 'rest',
    isHdr: isHeic(bytes) && isHdr(heicSignal(bytes)?.curve),
  };
}

/** A PNG is a row of chunks: four bytes of length, four letters of type, the content and a check sum. */
async function lackOfPng(bytes: Uint8Array<ArrayBuffer>, view: DataView): Promise<Lack> {
  const packed: Uint8Array<ArrayBuffer>[] = [];
  for (let at = 8; at + 8 <= bytes.length; at += 12 + view.getUint32(at)) {
    const type = letters(view, at + 4);
    if (type === 'IEND') return null;
    if (type === 'IDAT') packed.push(bytes.subarray(at + 8, at + 8 + view.getUint32(at)));
  }
  // It has no end, but its picture may be there: it is, if it can be unpacked up to the check sum that it closes with.
  if (typeof DecompressionStream === 'undefined') return 'rest';
  const unpacking = inParts(...packed).pipeThrough(new DecompressionStream('deflate')).pipeTo(new WritableStream());
  return unpacking.then(() => 'rest', () => 'picture');
}

/** A GIF is a row of blocks. The pixels of a frame are in pieces of up to 255 bytes, each after a byte of length, and a length of zero closes them. */
function lackOfGif(bytes: Uint8Array, view: DataView): Lack {
  let at = 13 + gifColors(bytes[10]!);
  while (bytes[at] === 0x21) at = afterGifPieces(bytes, at + 2);
  if (at + 11 > bytes.length || at >= contentEnd(bytes)) return 'picture';
  if (bytes[at] !== 0x2c) return null;
  const pieces = at + 10 + gifColors(bytes[at + 9]!);
  const end = afterGifPieces(bytes, pieces + 1);
  // After the first frame, the one that is shown, comes another block, the byte that ends the file, or nothing more.
  if (end === bytes.length || [0x21, 0x2c, 0x3b].includes(bytes[end]!)) return null;
  // Zeros and rubbish can stand there as well, after half a frame or after all of it. Then its pixels have to be counted.
  const pixels = view.getUint16(at + 5, true) * view.getUint16(at + 7, true);
  return countPixels(bytes, pieces) >= Math.max(1, pixels) ? 'rest' : 'picture';
}

/** How many pixels are packed in a frame. Each code stands for a run of them: one longer than the run before it, or one from the table that so comes about. */
function countPixels(bytes: Uint8Array, pieces: number): number {
  const clear = 1 << bytes[pieces]!;
  const runs = new Uint16Array(4096).fill(1, 0, clear);
  let [next, length, before, pixels, held, count] = [clear + 2, bytes[pieces]! + 1, 0, 0, 0, 0];
  for (let piece = pieces + 1; bytes[piece]; piece += bytes[piece]! + 1) {
    for (const byte of bytes.subarray(piece + 1, piece + 1 + bytes[piece]!)) {
      held |= byte << count;
      count += 8;
      while (count >= length) {
        const code = held & ((1 << length) - 1);
        held >>= length;
        count -= length;
        if (code === clear + 1) return pixels;
        if (code === clear) {
          [next, length, before] = [clear + 2, bytes[pieces]! + 1, 0];
          continue;
        }
        if (before > 0 && next < 4096) {
          runs[next++] = before + 1;
          if (next === 1 << length && length < 12) length++;
        }
        before = runs[code]!;
        pixels += before;
      }
    }
  }
  return pixels;
}

/** A BMP says where its rows start, and how long they are follows from its size. A black part of it looks the same as zeros that were never replaced. */
function lackOfBmp(view: DataView): Lack {
  if (view.byteLength < 18) return null;
  const heading = view.getUint32(14, true);
  // The two that programs write: a short one from the time of OS/2, and one that has been growing since. Other files may start with these letters.
  if (heading !== 12 && (heading < 40 || heading > 124)) return null;
  if (view.byteLength < 14 + heading) return 'picture';
  const [width, height, bits, packing] = heading === 12
    ? [view.getUint16(18, true), view.getUint16(20, true), view.getUint16(24, true), 0]
    : [view.getInt32(18, true), Math.abs(view.getInt32(22, true)), view.getUint16(28, true), view.getUint32(30, true)];
  // Only of rows that are not packed can the length be told. In two of the other ways it is just the colours that are laid out differently.
  if (packing !== 0 && !((packing === 3 || packing === 6) && bits >= 16)) return null;
  const row = (width * bits) / 8;
  // Each row is filled up to a multiple of four bytes, which some programs leave out in the last.
  return view.getUint32(10, true) + Math.ceil(row / 4) * 4 * (height - 1) + Math.ceil(row) > view.byteLength ? 'picture' : null;
}

/** A WebP is a row of chunks: four letters of type, four bytes of length, and the content, filled up to an even length. */
function lackOfWebp(view: DataView): Lack {
  for (let at = 12; at + 8 <= view.byteLength;) {
    const end = at + 8 + view.getUint32(at + 4, true);
    if (!['VP8 ', 'VP8L', 'ANMF'].includes(letters(view, at))) {
      at = end + (end & 1);
      continue;
    }
    // This is the picture, or the first of those that move. It may do without its last two bytes, which a browser can tell.
    if (end > view.byteLength + 2) return 'picture';
    return end > view.byteLength || 8 + view.getUint32(4, true) > view.byteLength ? 'rest' : null;
  }
  return 'picture';
}
