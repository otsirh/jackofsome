import { expect, test } from 'vitest';
import { crc32 } from '../src/crc32.ts';
import { zip } from '../src/zip.ts';
import { chosen, gone } from './gone.ts';

/** Reads an archive back the way an unpacker does: from the list at its end. */
async function unpack(archive: Blob) {
  const bytes = new Uint8Array(await archive.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const text = (from: number, length: number) => new TextDecoder().decode(bytes.subarray(from, from + length));

  const entries = [];
  let at = view.getUint32(end + 16, true);
  const listStart = at;
  for (let index = 0; index < view.getUint16(end + 10, true); index++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const [size, nameLength, local] = [view.getUint32(at + 24, true), view.getUint16(at + 28, true), view.getUint32(at + 42, true)];
    // The file itself has the same heading once more, right before its content.
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    expect(view.getUint32(local + 14, true)).toBe(view.getUint32(at + 16, true));
    expect(view.getUint32(local + 18, true)).toBe(size);
    expect(text(local + 30, view.getUint16(local + 26, true))).toBe(text(at + 46, nameLength));
    const content = bytes.subarray(local + 30 + nameLength, local + 30 + nameLength + size);
    entries.push({
      name: text(at + 46, nameLength),
      content: new TextDecoder().decode(content),
      checked: crc32(content) === view.getUint32(at + 16, true),
      method: view.getUint16(at + 10, true),
      flags: view.getUint16(at + 8, true),
      packed: view.getUint32(at + 20, true),
      date: view.getUint16(at + 14, true),
      time: view.getUint16(at + 12, true),
      system: bytes[at + 5],
      permissions: view.getUint16(at + 40, true).toString(8),
    });
    at += 46 + nameLength;
  }
  expect(at).toBe(end);
  expect(view.getUint32(end + 12, true)).toBe(end - listStart);
  return entries;
}

test('files come back out as they went in, in the same order', async () => {
  const archive = await zip([
    { name: 'first.jpg', blob: new Blob(['one']) },
    { name: 'empty.png', blob: new Blob([]) },
    { name: 'last.webp', blob: new Blob(['three', ' and more']) },
  ]);
  expect(archive.type).toBe('application/zip');
  const entries = await unpack(archive);
  expect(entries.map((entry) => [entry.name, entry.content])).toEqual([['first.jpg', 'one'], ['empty.png', ''], ['last.webp', 'three and more']]);
  expect(entries.every((entry) => entry.checked && entry.method === 0 && entry.packed === entry.content.length)).toBe(true);
});

test('names in any alphabet are marked as UTF-8', async () => {
  const [entry] = await unpack(await zip([{ name: 'снимка от морето 🌊.jpg', blob: new Blob(['x']) }]));
  expect(entry!.name).toBe('снимка от морето 🌊.jpg');
  expect(entry!.flags & 0x0800).toBe(0x0800);
});

test('an archive passes for one made under Unix, or the `unzip` of a Mac breaks off at the first name that is not in Latin letters', async () => {
  const [entry] = await unpack(await zip([{ name: 'снимка.jpg', blob: new Blob(['x']) }]));
  expect(entry!.system).toBe(3);
  // From there the permissions are looked for as well: a file that everybody can read, and its owner can change.
  expect(entry!.permissions).toBe('100644');
});

test('files carry the time they were packed', async () => {
  const [entry] = await unpack(await zip([{ name: 'a.jpg', blob: new Blob(['x']) }], new Date(2026, 11, 24, 14, 30, 58)));
  expect([entry!.date >> 9, (entry!.date >> 5) & 15, entry!.date & 31]).toEqual([2026 - 1980, 12, 24]);
  expect([entry!.time >> 11, (entry!.time >> 5) & 63, (entry!.time & 31) * 2]).toEqual([14, 30, 58]);
});

test('an archive of nothing is still an archive', async () => {
  const archive = await zip([]);
  expect(archive.size).toBe(22);
  expect(await unpack(archive)).toEqual([]);
});

test('a file that is not on the disk any more, or not all of it, makes no archive with a hole in it', async () => {
  await expect(zip([{ name: 'contract.pdf', blob: gone('contract.pdf') }])).rejects.toMatchObject({ reason: 'unreadable' });
  // Firefox gives what it still finds, and does not say that there was more.
  const shorter = chosen('contract.pdf', () => Promise.resolve(new ArrayBuffer(10)));
  await expect(zip([{ name: 'contract.pdf', blob: shorter }])).rejects.toMatchObject({ reason: 'unreadable' });
});
