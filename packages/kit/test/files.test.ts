import { expect, test } from 'vitest';
import { fileType, isWordFile, NotTextError, readText } from '../src/files.ts';

const file = (bytes: number[], name = 'a.txt') => new File([new Uint8Array(bytes)], name);

test('text is read in the encodings Bulgarian files come in', async () => {
  expect(await readText(new File(['Щерьо'], 'a.txt'))).toBe('Щерьо');
  expect(await readText(file([0xd9, 0xe5, 0xf0, 0xfc, 0xee]))).toBe('Щерьо'); // Windows-1251
  expect(await readText(file([0xff, 0xfe, 0x29, 0x04]))).toBe('Щ'); // UTF-16
});

test('files that are not text are refused', async () => {
  await expect(readText(file([0x50, 0x4b, 0, 3]))).rejects.toBeInstanceOf(NotTextError);
});

test('the type falls back to the extension', () => {
  expect(fileType(file([], 'DATA.JSON'))).toBe('application/json');
  expect(isWordFile(file([], 'заявление.doc'))).toBe(true);
  expect(isWordFile(file([], 'заявление.pdf'))).toBe(false);
});
