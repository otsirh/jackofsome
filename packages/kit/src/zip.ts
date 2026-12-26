import { crc32 } from './crc32.ts';
import { readBytes } from './reading.ts';

/** Fields are little-endian; `sizes` gives each one's bytes. */
function record(sizes: number[], values: number[], name: Uint8Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(sizes.reduce((sum, size) => sum + size, 0) + name.length);
  const view = new DataView(bytes.buffer);
  let at = 0;
  sizes.forEach((size, index) => {
    if (size === 2) view.setUint16(at, values[index]!, true);
    else view.setUint32(at, values[index]!, true);
    at += size;
  });
  bytes.set(name, at);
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
 * A ZIP archive with the files stored as they are: images and PDFs are compressed already, so
 * packing them again would only take time. Names must not repeat, see `uniqueNames()`.
 */
export async function zip(files: { name: string; blob: Blob }[], modified = new Date()): Promise<Blob> {
  const time = (modified.getHours() << 11) | (modified.getMinutes() << 5) | (modified.getSeconds() >> 1);
  const date = (Math.max(0, modified.getFullYear() - 1980) << 9) | ((modified.getMonth() + 1) << 5) | modified.getDate();

  const parts: BlobPart[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const { name, blob } of files) {
    const encoded = new TextEncoder().encode(name);
    const crc = crc32(await readBytes(blob));
    const shared = [VERSION, UTF8_NAMES, 0, time, date, crc, blob.size, blob.size, encoded.length, 0];
    const local = record([4, 2, 2, 2, 2, 2, 4, 4, 4, 2, 2], [0x04034b50, ...shared], encoded);
    directory.push(record([4, 2, 2, 2, 2, 2, 2, 4, 4, 4, 2, 2, 2, 2, 2, 4, 4], [0x02014b50, UNIX | VERSION, ...shared, 0, 0, 0, PERMISSIONS, offset], encoded));
    parts.push(local, blob);
    offset += local.length + blob.size;
  }
  const directorySize = directory.reduce((sum, entry) => sum + entry.length, 0);
  // Larger archives need a different layout, and would not fit in a browser's memory anyway.
  if (offset + directorySize > 0xffffffff || files.length > 0xffff) throw new Error('Too much for one ZIP archive');
  const end = record([4, 2, 2, 2, 2, 4, 4, 2], [0x06054b50, 0, 0, files.length, files.length, directorySize, offset, 0], new Uint8Array());
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}
