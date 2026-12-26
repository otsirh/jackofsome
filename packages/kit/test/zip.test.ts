import { describe, expect, test, vi } from 'vitest';
import { crc32 } from '../src/crc32.ts';
import { frame, zip } from '../src/zip.ts';
import { chosen, gone } from './gone.ts';

/** An archive of this size. `from` gives what stands at a place in it, and after that. */
interface Archive {
  size: number;
  from: (at: number) => Uint8Array;
}

const recordAt = ({ from }: Archive, at: number) => {
  const { buffer, byteOffset, length } = from(at);
  return new DataView(buffer, byteOffset, length);
};
const long = (record: DataView, at: number) => Number(record.getBigUint64(at, true));

/** What the end of an archive says about the list right before it. That is where an unpacker begins. */
function listOf(archive: Archive) {
  const at = archive.size - 22;
  const end = recordAt(archive, at);
  expect(end.getUint32(0, true)).toBe(0x06054b50);
  const usual = { files: end.getUint16(10, true), size: end.getUint32(12, true), start: end.getUint32(16, true) };
  if (at < 20 || recordAt(archive, at - 20).getUint32(0, true) !== 0x07064b50) return { ...usual, end: at, isLong: false };

  // The longer fields have a record of their own, and one more that says where it is.
  const place = long(recordAt(archive, at - 20), 8);
  const longer = recordAt(archive, place);
  expect([longer.getUint32(0, true), long(longer, 4), place + 12 + 44]).toEqual([0x06064b50, 44, at - 20]);
  const list = { files: long(longer, 32), size: long(longer, 40), start: long(longer, 48) };
  // A field that is too short for its number is full, and the others say the same as before.
  expect(usual).toEqual({ files: Math.min(list.files, 0xffff), size: Math.min(list.size, 0xffffffff), start: Math.min(list.start, 0xffffffff) });
  return { ...list, end: place, isLong: true };
}

/** Numbers of a record. Each that is too large for its field stands in a longer one instead, at the end of the record. Nothing else does. */
function numbersOf(record: DataView, places: number[], end: number, length: number): number[] {
  const full = places.filter((place) => record.getUint32(place, true) === 0xffffffff);
  expect(length).toBe(full.length && 4 + 8 * full.length);
  if (full.length > 0) expect([record.getUint16(end, true), record.getUint16(end + 2, true)]).toEqual([1, 8 * full.length]);
  return places.map((place) => (full.includes(place) ? long(record, end + 4 + 8 * full.indexOf(place)) : record.getUint32(place, true)));
}

/** Reads the files of an archive back by its list, the way an unpacker does. */
function filesOf(archive: Archive) {
  const text = (at: number, length: number, skip: number) => new TextDecoder().decode(archive.from(at).subarray(skip, skip + length));
  const list = listOf(archive);
  const files = [];
  let at = list.start;
  for (let index = 0; index < list.files; index++) {
    const entry = recordAt(archive, at);
    expect(entry.getUint32(0, true)).toBe(0x02014b50);
    const [nameLength, extraLength] = [entry.getUint16(28, true), entry.getUint16(30, true)];
    const [size, packed, start] = numbersOf(entry, [24, 20, 42], 46 + nameLength, extraLength) as [number, number, number];
    // The file itself has the same heading once more, right before its content.
    const heading = recordAt(archive, start);
    expect(heading.getUint32(0, true)).toBe(0x04034b50);
    expect(heading.getUint32(14, true)).toBe(entry.getUint32(16, true));
    expect(numbersOf(heading, [22, 18], 30 + nameLength, heading.getUint16(28, true))).toEqual([size, packed]);
    expect(text(start, heading.getUint16(26, true), 30)).toBe(text(at, nameLength, 46));
    const contentStart = 30 + nameLength + heading.getUint16(28, true);
    const content = archive.from(start).subarray(contentStart, contentStart + size);
    files.push({
      name: text(at, nameLength, 46),
      size,
      start,
      content: new TextDecoder().decode(content),
      checked: crc32(content) === entry.getUint32(16, true),
      method: entry.getUint16(10, true),
      flags: entry.getUint16(8, true),
      packed,
      date: entry.getUint16(14, true),
      time: entry.getUint16(12, true),
      system: entry.getUint8(5),
      permissions: entry.getUint16(40, true).toString(8),
      version: entry.getUint16(6, true),
    });
    at += 46 + nameLength + extraLength;
  }
  expect(at).toBe(list.end);
  expect(list.size).toBe(list.end - list.start);
  return files;
}

async function unpack(archive: Blob) {
  const bytes = new Uint8Array(await archive.arrayBuffer());
  return filesOf({ size: bytes.length, from: (at) => bytes.subarray(at) });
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

test('an archive with nothing large in it stays as it was, byte for byte', async () => {
  const files = [{ name: 'снимка.jpg', blob: new Blob(['one']) }, { name: 'empty.png', blob: new Blob([]) }];
  const archive = await zip(files, new Date(2026, 11, 24, 14, 30, 58));
  expect(Buffer.from(await archive.arrayBuffer()).toString('hex')).toBe(
    '504b0304140000080000dd73985df1866c7a030000000300000010000000d181d0bdd0b8d0bcd0bad0b02e6a70676f6e65504b0304140000' +
    '080000dd73985d00000000000000000000000009000000656d7074792e706e67504b01021403140000080000dd73985df1866c7a03000000' +
    '03000000100000000000000000000000a48100000000d181d0bdd0b8d0bcd0bad0b02e6a7067504b01021403140000080000dd73985d0000' +
    '00000000000000000000090000000000000000000000a48131000000656d7074792e706e67504b0506000000000200020075000000580000' +
    '000000',
  );
});

describe('when a number is too large for its field, a longer one has it', () => {
  const FULL = 0xffffffff;
  /** An archive with files of these sizes. In place of what is in them there are holes, so gigabytes take no room. */
  const around = (sizes: number[]) => {
    const files = sizes.map((size, index) => ({ name: `${index + 1}.png`, size, crc: index }));
    const { headings, end } = frame(files, new Date());
    const starts: number[] = [];
    let size = 0;
    for (const [index, heading] of headings.entries()) {
      starts.push(size);
      size += heading.length + sizes[index]!;
    }
    const [endStart, last] = [size, Buffer.concat(end)];
    const from = (at: number) => (at < endStart ? headings[starts.indexOf(at)]! : last.subarray(at - endStart));
    return { starts, archive: { size: endStart + last.length, from } };
  };
  /** The size of a first file after which the next thing in the archive has this place. */
  const upTo = (place: number) => place - 30 - '1.png'.length;
  /** How long the list is with one file in it. */
  const LIST = 46 + '1.png'.length;

  test.each<[what: string, sizes: number[], longer: number, isLong?: boolean]>([
    ['photos of 4.5 GB together', Array<number>(180).fill(25_000_000), 8],
    ['a file of more than 4 GB, and others before and after it', [5, 5e9, 5], 2],
    ['a file as large as the field can say', [FULL, 5], 2],
    ['a file that begins where the field ends', [upTo(FULL), 5], 1],
    ['a file that begins right before the field ends', [upTo(FULL - 1), 5], 0],
    ['a list that begins before the field ends, and ends after it', [upTo(FULL - LIST) + 1], 0],
    ['a list that ends where the field does', [upTo(FULL - LIST)], 0, false],
  ])('%s', (_, sizes, longer, isLong = true) => {
    const { starts, archive } = around(sizes);
    const files = filesOf(archive);
    expect(files.map(({ name, size, start }) => [name, size, start])).toEqual(sizes.map((size, index) => [`${index + 1}.png`, size, starts[index]]));
    // What an older program can read, it is not kept from.
    expect(files.map(({ version }) => version)).toEqual([...Array<number>(sizes.length - longer).fill(20), ...Array<number>(longer).fill(45)]);
    expect(listOf(archive).isLong).toBe(isLong);
  });

  test.each([[65_535, false], [65_536, true]])('%i files', (count, isLong) => {
    expect(listOf(around(Array<number>(count).fill(5)).archive)).toMatchObject({ files: count, isLong });
  });
});

test('while it goes through a large file, the page has its turn again and again', async () => {
  // A device on which every step takes long.
  let now = performance.now();
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 60));
  const turns = vi.spyOn(globalThis, 'MessageChannel');
  const archive = await zip([{ name: 'scan.pdf', blob: new Blob(['a scan', new Uint8Array(5_000_000)]) }]);
  const count = turns.mock.calls.length;
  turns.mockRestore();
  clock.mockRestore();
  expect(count).toBeGreaterThanOrEqual(5);
  expect(await unpack(archive)).toMatchObject([{ size: 5_000_006, checked: true }]);
});

test('once nobody waits for the archive any more, no other file is read for it', async () => {
  const stop = new AbortController();
  const first = chosen('first.pdf', () => {
    stop.abort();
    return Promise.resolve(new ArrayBuffer(5000));
  });
  const read = vi.fn(() => Promise.resolve(new ArrayBuffer(5000)));
  const files = [first, chosen('second.pdf', read)].map((blob) => ({ name: blob.name, blob }));
  await expect(zip(files, new Date(), stop.signal)).rejects.toBe(stop.signal.reason);
  expect(read).not.toHaveBeenCalled();
});
