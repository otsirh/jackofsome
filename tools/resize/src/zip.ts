const TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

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
 * A ZIP archive with the files stored as they are: images are compressed already, so
 * packing them again would only take time. Names must not repeat.
 */
export async function zip(files: { name: string; blob: Blob }[], modified = new Date()): Promise<Blob> {
  const time = (modified.getHours() << 11) | (modified.getMinutes() << 5) | (modified.getSeconds() >> 1);
  const date = (Math.max(0, modified.getFullYear() - 1980) << 9) | ((modified.getMonth() + 1) << 5) | modified.getDate();

  const parts: BlobPart[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const { name, blob } of files) {
    const encoded = new TextEncoder().encode(name);
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    const shared = [VERSION, UTF8_NAMES, 0, time, date, crc, blob.size, blob.size, encoded.length, 0];
    const local = record([4, 2, 2, 2, 2, 2, 4, 4, 4, 2, 2], [0x04034b50, ...shared], encoded);
    directory.push(record([4, 2, 2, 2, 2, 2, 2, 4, 4, 4, 2, 2, 2, 2, 2, 4, 4], [0x02014b50, VERSION, ...shared, 0, 0, 0, 0, offset], encoded));
    parts.push(local, blob);
    offset += local.length + blob.size;
  }
  const directorySize = directory.reduce((sum, entry) => sum + entry.length, 0);
  // Larger archives need a different layout, and would not fit in a browser's memory anyway.
  if (offset + directorySize > 0xffffffff || files.length > 0xffff) throw new Error('Too much for one ZIP archive');
  const end = record([4, 2, 2, 2, 2, 4, 4, 2], [0x06054b50, 0, 0, files.length, files.length, directorySize, offset, 0], new Uint8Array());
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}
