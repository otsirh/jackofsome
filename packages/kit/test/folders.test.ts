import { describe, expect, test, vi } from 'vitest';
import { fileType, readText } from '../src/files.ts';
import { openFolder } from '../src/folders.ts';
import { FileError, filesOf, isFolder } from '../src/reading.ts';
import { asked, dropped, empty, entry, type Content } from './dropped.ts';

const folder = (content: Content, name = 'Holiday') => dropped({ [name]: content })[0]!;

const PHOTOS = ['image/jpeg', 'image/png'];
const names = (files: File[]) => files.map(({ name }) => name);
/** The files of these kinds in a folder, and the names of all else. */
async function inside(content: Content, types = PHOTOS) {
  const { files, leftOut } = await openFolder(folder(content), types);
  return { files: names(files), leftOut };
}

describe('what was dropped', () => {
  test('a folder is told from a file, in the place where it is', () => {
    const files = dropped({ 'a.jpg': 'x', Holiday: {}, 'b.jpg': 'x' });
    expect(names(files)).toEqual(['a.jpg', 'Holiday', 'b.jpg']);
    expect(files.map(isFolder)).toEqual([false, true, false]);
  });

  test('a document that is a folder on the disk is no folder to the person', () => {
    const [letter, library] = dropped({ 'Letter.pages': { 'preview.jpg': '' }, 'Photos Library.photoslibrary': {} });
    expect([letter, library].map((file) => isFolder(file!))).toEqual([false, false]);
    // Safari makes a ZIP of it, and says all the same that it is a folder.
    expect(isFolder(dropped({ 'Letter.pages.zip': {} }, 'application/zip')[0]!)).toBe(false);
  });

  test('a browser that says nothing about folders gives the files as they are', () => {
    const file = new File([], 'a.jpg');
    expect(filesOf({ files: [file] } as unknown as DataTransfer)).toEqual([file]);
    expect(filesOf({ files: [file], items: [{ kind: 'file' }] } as unknown as DataTransfer)).toEqual([file]);
    expect(filesOf({ files: [file], items: [{ kind: 'file', webkitGetAsEntry: () => null }] } as unknown as DataTransfer)).toEqual([file]);
    expect(filesOf(null)).toEqual([]);
  });

  test('text beside the files does not mix up which of them is the folder', () => {
    const [file, holiday] = [new File([], 'a.jpg'), new File([], 'Holiday')];
    const items = [
      { kind: 'string', webkitGetAsEntry: () => null },
      { kind: 'file', webkitGetAsEntry: () => entry('a.jpg', '') },
      { kind: 'file', webkitGetAsEntry: () => entry('Holiday', {}) },
    ];
    expect(filesOf({ files: [file, holiday], items } as unknown as DataTransfer).map(isFolder)).toEqual([false, true]);
  });
});

describe('what is in a folder', () => {
  test('it comes in the order of the names, where 2 is before 10, with the folders in it in their places', async () => {
    const content = {
      'IMG_10.jpg': '', 'IMG_2.jpg': '', 'Day 10': { 'z.jpg': '' }, 'IMG_1.jpg': '',
      'Day 2': { 'b.jpg': '', Evening: { 'c.jpg': '' }, 'a.jpg': '', 'd.jpg': '' },
    };
    expect((await inside(content)).files).toEqual(['a.jpg', 'b.jpg', 'd.jpg', 'c.jpg', 'z.jpg', 'IMG_1.jpg', 'IMG_2.jpg', 'IMG_10.jpg']);
  });

  test('all of it comes, however many there are', async () => {
    const many = Array.from({ length: 250 }, (_, index) => `photo ${index + 1}.jpg`);
    // As the disk may give them: in no order at all.
    const { files } = await inside({ ...empty(many.toReversed()), Rest: empty(many) });
    expect(files).toEqual([...many, ...many]);
  });

  test('what the system hides stays hidden', async () => {
    const hidden = ['.DS_Store', '._IMG_1.jpg', '.trash.png', 'Thumbs.db', 'desktop.ini', 'Icon\r'];
    const content = { ...empty(hidden), '.git': { 'a.png': '' }, '__MACOSX': { 'b.png': '' }, '$RECYCLE.BIN': { 'c.png': '' }, 'IMG_1.jpg': '' };
    expect(await inside(content)).toEqual({ files: ['IMG_1.jpg'], leftOut: [] });
  });

  test('of other kinds there are only the names, and of a document that is a folder too', async () => {
    const content = { 'notes.txt': '', 'a.jpg': '', 'film.mov': '', Texts: { 'b.docx': '', 'c.png': '' }, 'Letter.pages': { 'preview.jpg': '' } };
    expect(await inside(content)).toEqual({ files: ['a.jpg', 'c.png'], leftOut: ['film.mov', 'Letter.pages', 'notes.txt', 'b.docx'] });
  });

  test('a name without an extension says nothing, so there the file itself is asked', async () => {
    const { files, leftOut } = await openFolder(folder({ scan: '%PDF-1.7\n', 'Contract 12.03.2026': '%PDF-1.7\n', notes: 'Read me' }), ['application/pdf']);
    expect(names(files)).toEqual(['Contract 12.03.2026', 'scan']);
    expect(files.map(fileType)).toEqual(['application/pdf', 'application/pdf']);
    expect(leftOut).toEqual(['notes']);
  });

  test('a film is not read to find out that it is one: all of it may have to come from iCloud first', async () => {
    const read = vi.spyOn(Blob.prototype, 'arrayBuffer');
    await inside({ 'film.mov': '', 'archive.zip': '', 'a.jpg': '' });
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
  });

  test('a folder in it that may not be opened is left out, and named', async () => {
    expect(await inside({ 'a.jpg': '', Locked: null, Open: { 'b.jpg': '' } })).toEqual({ files: ['a.jpg', 'b.jpg'], leftOut: ['Locked'] });
  });

  test.each<[string, Content]>([
    ['an empty one', {}], ['one with only other files', { 'notes.txt': '', Texts: { 'b.txt': '' } }], ['one with only hidden files', { '.DS_Store': '' }],
    ['one that may not be opened', null],
  ])('%s has nothing in it for a tool', async (_, content) => {
    await expect(inside(content)).rejects.toMatchObject({ reason: 'nothing' });
  });
});

describe('the wrong folder, such as the whole disk', () => {
  const crowd = (length: number) => empty(Array.from({ length }, (_, index) => `${index}.js`));

  test('looking stops soon, wherever the files are', async () => {
    asked.times = 0;
    await expect(inside({ 'a.jpg': '', ...crowd(30_000) })).rejects.toMatchObject({ reason: 'tooMany' });
    expect(asked.times).toBeLessThan(60);

    asked.times = 0;
    const spread = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [`module ${index}`, crowd(100)]));
    await expect(inside({ 'a.jpg': '', projects: { deep: spread } })).rejects.toMatchObject({ reason: 'tooMany' });
    expect(asked.times).toBeLessThan(700);
  });

  test('folders count too, also when each has only another one in it', async () => {
    let deep: Content = {};
    for (let depth = 0; depth < 20_000; depth++) deep = { Again: deep };
    await expect(inside(deep)).rejects.toMatchObject({ reason: 'tooMany' });
  });

  test('a large folder of the right kind is not a wrong one', async () => {
    const photos = Array.from({ length: 3000 }, (_, index) => `${index}.jpg`);
    expect((await inside(empty(photos))).files).toEqual(photos);
  });
});

test('whoever reads a folder as if it were a file is told what it is', async () => {
  const error = await readText(folder({ 'a.txt': 'x' }), 'en').catch((error: unknown) => error);
  expect(error).toBeInstanceOf(FileError);
  expect(error).toMatchObject({ reason: 'folder' });
});
