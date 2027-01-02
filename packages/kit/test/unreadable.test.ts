import { describe, expect, test } from 'vitest';
import { NotTextError, readText, realType } from '../src/files.ts';
import { PackageError, readBytes } from '../src/reading.ts';
import { dropped } from './dropped.ts';
import { chosen, gone } from './gone.ts';

const UNREADABLE = { name: 'Error', reason: 'unreadable' };

describe('a file that cannot be read any more', () => {
  test.each(['NotFoundError', 'NotReadableError', 'AbortError'])('it is one and the same in every browser, also where it is called %s', async (error) => {
    await expect(readBytes(gone('photo.jpg', error))).rejects.toMatchObject(UNREADABLE);
    await expect(readBytes(gone('photo.jpg', error), 64)).rejects.toMatchObject(UNREADABLE);
  });

  test('a browser may give less than there was, and say nothing', async () => {
    await expect(readBytes(chosen('photo.jpg', async () => new ArrayBuffer(0)))).rejects.toMatchObject(UNREADABLE);
    await expect(readBytes(chosen('photo.jpg', async () => new ArrayBuffer(1000)))).rejects.toMatchObject(UNREADABLE);
  });

  test('nor is it taken for an empty one, which it is in Chrome if nobody asked for its size before', async () => {
    const file = Object.assign(gone('photo.jpg'), { slice: () => new Blob() });
    Object.defineProperty(file, 'size', { value: 0 });
    await expect(readBytes(file)).rejects.toMatchObject(UNREADABLE);
    await expect(readBytes(file, 64)).rejects.toMatchObject(UNREADABLE);
  });

  test('it is not taken for a text or for what its name says', async () => {
    await expect(readText(gone('notes.txt'), 'en')).rejects.toMatchObject(UNREADABLE);
    await expect(realType(gone('scan.pdf'))).rejects.toMatchObject(UNREADABLE);
    await expect(realType(gone('Photos'))).rejects.toMatchObject(UNREADABLE);
  });
});

/** A file that says it is so large, and is there up to some place. `read` is what comes of asking for all of it. */
function large(name: string, read: () => Promise<ArrayBuffer>, { upTo = 3e9, start = '' } = {}): File {
  const slice = (from: number, to: number) => new Blob([start.slice(from, to).padEnd(Math.max(0, Math.min(to, upTo) - from), '-')]);
  return Object.defineProperty(Object.assign(new File([], name), { arrayBuffer: read, slice }), 'size', { value: 3e9 });
}

const refused = () => Promise.reject(new DOMException('', 'NotReadableError'));

describe('what else cannot be read is something else', () => {
  test('a file that the page has no room for is still there', async () => {
    const refusal = new DOMException('', 'NotReadableError');
    const film = chosen('film.pdf', () => Promise.reject(refusal));
    film.slice = () => new Blob(['x']);
    await expect(readBytes(film)).rejects.toBe(refusal);
  });

  test.each([
    ['in Chrome', refused],
    ['in Firefox, which gives a part of it and says nothing', async () => new ArrayBuffer(1000)],
    ['where there is no memory left', () => Promise.reject(new RangeError('Array buffer allocation failed'))],
  ])('if it is a large one, its size is why: %s', async (_, read) => {
    await expect(readBytes(large('film.pdf', read))).rejects.toMatchObject({ reason: 'noRoom' });
    await expect(readText(large('log.txt', read), 'en')).rejects.toMatchObject({ reason: 'noRoom' });
  });

  test('a large one that has been cut short since it was chosen is not too large', async () => {
    await expect(readBytes(large('film.pdf', async () => new ArrayBuffer(1000), { upTo: 2e9 }))).rejects.toMatchObject(UNREADABLE);
  });

  test('a film is no text, however large it is', async () => {
    await expect(readText(large('film.mp4', refused, { start: '\0\0\0 ftypisom' }), 'en')).rejects.toBeInstanceOf(NotTextError);
  });

  test('a document that is a folder on the disk has not been moved. Its name says what it is', async () => {
    await expect(readBytes(gone('Letter.pages'))).rejects.toBeInstanceOf(PackageError);
    expect(await realType(gone('Letter.pages'))).toBe('application/vnd.apple.pages');
  });

  test('a folder is a folder', async () => {
    const [holiday] = dropped({ Holiday: { 'a.jpg': '' } });
    await expect(readBytes(holiday!)).rejects.toMatchObject({ reason: 'folder' });
    await expect(realType(holiday!)).rejects.toMatchObject({ reason: 'folder' });
  });

  test('an empty file has been read when nothing came', async () => {
    expect(await readBytes(new File([], 'empty.txt'))).toEqual(new Uint8Array());
  });
});

test('of a long file only the beginning is read, if that is all that is asked for', async () => {
  const file = new File(['%PDF-1.7\n', 'x'.repeat(100_000)], 'scan');
  file.arrayBuffer = () => Promise.reject(new Error('All of it was read'));
  expect(new TextDecoder().decode(await readBytes(file, 8))).toBe('%PDF-1.7');
});
