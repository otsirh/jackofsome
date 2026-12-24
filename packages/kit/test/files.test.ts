import { expect, test } from 'vitest';
import { fileType, isWordFile, NotTextError, pickerAccept, readText } from '../src/files.ts';

const file = (bytes: number[], name = 'a.txt') => new File([new Uint8Array(bytes)], name);

test('text is read in the encodings Bulgarian files come in', async () => {
  expect(await readText(new File(['Щерьо'], 'a.txt'), 'bg')).toBe('Щерьо');
  expect(await readText(file([0xd9, 0xe5, 0xf0, 0xfc, 0xee]), 'bg')).toBe('Щерьо'); // Windows-1251
  expect(await readText(file([0xff, 0xfe, 0x29, 0x04]), 'bg')).toBe('Щ'); // UTF-16
});

test('old files are read in the encoding of the reader’s language', async () => {
  const polish = file([0xbf, 0xf3, 0xb3, 0xe6]); // Windows-1250
  expect(await readText(polish, 'pl')).toBe('żółć');
  const greek = file([0xea, 0xe1, 0xeb, 0xe7, 0xec, 0xdd, 0xf1, 0xe1]); // Windows-1253
  expect(await readText(greek, 'el')).toBe('καλημέρα');
  const japanese = file([0x93, 0xfa, 0x96, 0x7b]); // Shift_JIS
  expect(await readText(japanese, 'ja')).toBe('日本');
});

test('where the language does not tell, the letters do', async () => {
  const german = file([0x47, 0x72, 0xfc, 0xdf, 0x65, 0x20, 0x61, 0x75, 0x73, 0x20, 0x4d, 0xfc, 0x6e, 0x63, 0x68, 0x65, 0x6e]);
  const french = file([0x4c, 0x92, 0xe9, 0x74, 0xe9, 0x20, 0x64, 0x65, 0x72, 0x6e, 0x69, 0x65, 0x72, 0x2c, 0x20, 0xe0, 0x20, 0x4e, 0x6f, 0xeb, 0x6c]);
  const bulgarian = file([0xd9, 0xe5, 0xf0, 0xfc, 0xee, 0x20, 0x35, 0x20, 0xeb, 0xe2]);
  for (const lang of ['en', 'de', 'fr', 'hi'] as const) {
    expect(await readText(german, lang)).toBe('Grüße aus München');
    expect(await readText(french, lang)).toBe('L’été dernier, à Noël');
    expect(await readText(bulgarian, lang)).toBe('Щерьо 5 лв');
  }
});

test('a file cut off in the middle of a letter is still read as what it is', async () => {
  const bytes = [...new TextEncoder().encode('Здравей, свят')].slice(0, -1);
  expect(await readText(file(bytes), 'en')).toBe('Здравей, свя\ufffd');
});

test('files that are not text are refused', async () => {
  await expect(readText(file([0x50, 0x4b, 0, 3]), 'en')).rejects.toBeInstanceOf(NotTextError);
});

test('the type comes from an extension we know, whatever the system says', () => {
  expect(fileType(file([], 'DATA.JSON'))).toBe('application/json');
  expect(fileType(new File([], 'export.csv', { type: 'application/vnd.ms-excel' }))).toBe('text/csv');
  expect(fileType(new File([], 'снимка.png', { type: 'image/png' }))).toBe('image/png');
  // Windows knows HEIC photos only as files.
  expect(fileType(new File([], 'IMG_0042.HEIC', { type: 'application/octet-stream' }))).toBe('image/heic');
  expect(fileType(new File([], 'data.bin', { type: 'application/octet-stream' }))).toBe('application/octet-stream');
  expect(fileType(file([], 'no extension'))).toBe('');
  expect(isWordFile(file([], 'заявление.doc'))).toBe(true);
  expect(isWordFile(file([], 'заявление.pdf'))).toBe(false);
});

test('a file picker is told the extensions too, for systems that do not know the type', () => {
  expect(pickerAccept(['application/pdf', 'image/heic', 'image/jpeg'])).toEqual(['application/pdf', 'image/heic', 'image/jpeg', '.pdf', '.jpg', '.jpeg', '.heic']);
  expect(pickerAccept(['video/mp4'])).toEqual(['video/mp4']);
});
