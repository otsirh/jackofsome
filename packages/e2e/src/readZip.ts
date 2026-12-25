import { crc32, inflateRawSync } from 'node:zlib';
import type { TestFile } from './files.ts';

/** What is in a ZIP archive, by its list at the end, as programs that open one read it. Every file is checked against its sum. */
export function readZip(archive: Pick<TestFile, 'bytes'>): TestFile[] {
  const bytes = Buffer.from(archive.bytes);
  const end = bytes.lastIndexOf(Buffer.from('PK\x05\x06'));
  if (end < 0) throw new Error('This is not a ZIP archive');
  let at = bytes.readUInt32LE(end + 16);
  return Array.from({ length: bytes.readUInt16LE(end + 10) }, () => {
    const [flags, method, sum, packed] = [bytes.readUInt16LE(at + 8), bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 16), bytes.readUInt32LE(at + 20)];
    const [nameLength, extraLength, commentLength, start] = [bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    // One flag says that the name is in UTF-8. Without it, other letters come out differently on every system.
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString(flags & 0x0800 ? 'utf8' : 'latin1');
    at += 46 + nameLength + extraLength + commentLength;
    const from = start + 30 + bytes.readUInt16LE(start + 26) + bytes.readUInt16LE(start + 28);
    const body = bytes.subarray(from, from + packed);
    const content = method === 0 ? body : inflateRawSync(body);
    if (crc32(content) !== sum) throw new Error(`${name} is damaged in the archive`);
    return { name, bytes: new Uint8Array(content) };
  });
}
