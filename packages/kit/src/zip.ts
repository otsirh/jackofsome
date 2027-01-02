import { wholeBlob } from './blobs.ts';
import { breathe } from './breathe.ts';
import { crc32 } from './crc32.ts';
import { readBytes } from './reading.ts';

/** Fields are little-endian; `sizes` gives each one's bytes. What has no fixed size, such as a name, comes after them. */
function record(sizes: number[], values: number[], ...rest: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(sizes.reduce((sum, size) => sum + size, 0) + rest.reduce((sum, { length }) => sum + length, 0));
  const view = new DataView(bytes.buffer);
  let at = 0;
  sizes.forEach((size, index) => {
    const value = values[index]!;
    if (size === 2) view.setUint16(at, value, true);
    else if (size === 4) view.setUint32(at, value, true);
    else view.setBigUint64(at, BigInt(value), true);
    at += size;
  });
  for (const part of rest) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

const UTF8_NAMES = 0x0800;
const VERSION = 20;
/**
 * The archive says that it was made under Unix. In one from DOS the `unzip` of a Mac takes the names for an old alphabet,
 * whatever the mark says, and breaks off at the first that is not in Latin letters.
 */
const UNIX = 3 << 8;
/** From there the permissions are read too: a file that everybody can read, and its owner can change. */
const PERMISSIONS = 0o100644 << 16;

/**
 * The most that a field holds: 4 GB, and 65,535 files. One that is full says that the number stands in a longer field. Those
 * came with a later version of the format (ZIP64).
 */
const FULL = 0xffffffff;
const FULL_COUNT = 0xffff;
const LONGER_VERSION = 45;

/** Longer fields for those of the numbers that need one, in this order. They stand after the name. */
function longer(...values: number[]): Uint8Array {
  const large = values.filter((value) => value >= FULL);
  return large.length === 0 ? new Uint8Array() : record([2, 2, ...large.map(() => 8)], [1, 8 * large.length, ...large]);
}

/**
 * All of an archive but the files themselves: the heading in front of each of them, and what comes after the last. A longer
 * field is there only where a number needs one, so any other archive can still be opened by programs that do not know them.
 */
export function frame(files: { name: string; size: number; crc: number }[], modified: Date) {
  const time = (modified.getHours() << 11) | (modified.getMinutes() << 5) | (modified.getSeconds() >> 1);
  const date = (Math.max(0, modified.getFullYear() - 1980) << 9) | ((modified.getMonth() + 1) << 5) | modified.getDate();

  const headings: Uint8Array<ArrayBuffer>[] = [];
  const end: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const { name, size, crc } of files) {
    const encoded = new TextEncoder().encode(name);
    const short = Math.min(size, FULL);
    const shared = ({ length }: Uint8Array) => [length > 0 ? LONGER_VERSION : VERSION, UTF8_NAMES, 0, time, date, crc, short, short, encoded.length, length];
    const inHeading = longer(size, size);
    const inList = longer(size, size, offset);
    const heading = record([4, 2, 2, 2, 2, 2, 4, 4, 4, 2, 2], [0x04034b50, ...shared(inHeading)], encoded, inHeading);
    headings.push(heading);
    end.push(record(
      [4, 2, 2, 2, 2, 2, 2, 4, 4, 4, 2, 2, 2, 2, 2, 4, 4],
      [0x02014b50, UNIX | VERSION, ...shared(inList), 0, 0, 0, PERMISSIONS, Math.min(offset, FULL)],
      encoded, inList,
    ));
    offset += heading.length + size;
  }

  const count = files.length;
  const listSize = end.reduce((sum, entry) => sum + entry.length, 0);
  if (count > FULL_COUNT || offset + listSize > FULL) {
    end.push(
      record([4, 8, 2, 2, 4, 4, 8, 8, 8, 8], [0x06064b50, 44, UNIX | LONGER_VERSION, LONGER_VERSION, 0, 0, count, count, listSize, offset]),
      // An archive is read from its end, and this says where the record before it is.
      record([4, 4, 8, 4], [0x07064b50, 0, offset + listSize, 1]),
    );
  }
  const shortCount = Math.min(count, FULL_COUNT);
  end.push(record([4, 2, 2, 2, 2, 4, 4, 2], [0x06054b50, 0, 0, shortCount, shortCount, Math.min(listSize, FULL), Math.min(offset, FULL), 0]));
  return { headings, end };
}

/** After so many bytes the page may have its turn. */
const STEP = 1_000_000;

async function checksum(blob: Blob): Promise<number> {
  // Read as a whole. Chromium copies a part before it gives it, and a private window has room for 2 GB in all, so that may fail.
  const bytes = await readBytes(blob);
  let crc = 0;
  for (let at = 0; at < bytes.length; at += STEP) {
    crc = crc32(bytes.subarray(at, at + STEP), crc);
    await breathe();
  }
  return crc;
}

/**
 * A ZIP archive with the files stored as they are: images and PDFs are compressed already, so
 * packing them again would only take time. Names must not repeat, see `uniqueNames()`.
 */
export async function zip(files: { name: string; blob: Blob }[], modified = new Date(), givenUp?: AbortSignal): Promise<Blob> {
  const read = [];
  for (const { name, blob } of files) {
    read.push({ name, size: blob.size, crc: await checksum(blob) });
    givenUp?.throwIfAborted();
  }
  const { headings, end } = frame(read, modified);
  return wholeBlob([...files.flatMap(({ blob }, index) => [headings[index]!, blob]), ...end], 'application/zip');
}
