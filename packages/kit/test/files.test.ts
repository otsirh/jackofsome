import { afterEach, expect, test, vi } from 'vitest';
import { fileType, isWordFile, newFileName, NotTextError, pickerAccept, readText } from '../src/files.ts';

const file = (bytes: number[], name = 'a.txt') => new File([new Uint8Array(bytes)], name);
const bytesIn = (text: string) => new TextEncoder().encode(text).length;

afterEach(() => vi.unstubAllGlobals());

test('a finished file is called after the one it was made from', () => {
  expect(newFileName('contract.pdf', '-signed.pdf')).toBe('contract-signed.pdf');
  expect(newFileName('IMG_0042.HEIC', '.jpg')).toBe('IMG_0042.jpg');
  expect(newFileName('a.b.c.PDF', '-pages.pdf')).toBe('a.b.c-pages.pdf');
  expect(newFileName('photo.jpg_large', '.png')).toBe('photo.png');
  expect(newFileName('scan', '-small.pdf')).toBe('scan-small.pdf');
});

test('a name that is fine stays as it is, whatever it is written in', () => {
  const names = [
    'договор „Петрова“ №5', 'μισθωτήριο', 'عقد إيجار', 'חוזה', 'किराया अनुबंध', 'สัญญาเช่า', '契約書　2026', '임대차 계약서',
    // Persian has a character nobody sees, a Mac may keep an accent apart from its letter, and one emoji can be several.
    'می‌خواهم', 'Йордан é 한글'.normalize('NFD'), '👨‍👩‍👧 🇧🇬 👍🏽 1️⃣',
    ' with  spaces ', "it's 100% [final], v2 + #3 & {more}; ~$5 = @home!", '-', 'dots...',
  ];
  for (const name of names) expect(newFileName(`${name}.pdf`, '-signed.pdf')).toBe(`${name}-signed.pdf`);
});

test('what follows the last dot is not always an extension', () => {
  for (const name of ['Договор 12.03.2026', 'Договор 12.03.2026г', 'Договор с М.Петрова', 'Contract No. 5', 'Mr. Smith']) {
    expect(newFileName(name, '-signed.pdf')).toBe(`${name}-signed.pdf`);
  }
});

test('a long name is cut between whole letters, and keeps its ending', () => {
  // Each of these is one letter or one picture to a person, though the last is made of seven characters.
  const letters = ['x', 'д', '漢', 'й'.normalize('NFD'), 'ế'.normalize('NFD'), '한'.normalize('NFD'), 'कि', 'กี่', '😀', '👍🏽', '🇧🇬', '1️⃣', '👨‍👩‍👧‍👦'];
  for (const letter of letters) {
    const fits = letter.repeat(Math.floor((230 - '-signed.pdf'.length) / bytesIn(letter)));
    for (const name of [letter.repeat(255), fits]) expect(newFileName(`${name}.pdf`, '-signed.pdf'), letter).toBe(`${fits}-signed.pdf`);
  }
  // Cut between two words, it does not end in a space.
  expect(newFileName(`${'а '.repeat(200)}.pdf`, '-signed.pdf')).toBe(`${'а '.repeat(72)}а-signed.pdf`);
});

test('an old browser, which cannot tell whole letters, cuts long names too', () => {
  vi.stubGlobal('Intl', {});
  const accented = 'й'.normalize('NFD');
  expect(newFileName(`${accented.repeat(200)}.pdf`, '-signed.pdf')).toBe(`${accented.repeat(54)}-signed.pdf`);
  expect(newFileName('contract.pdf', '-signed.pdf')).toBe('contract-signed.pdf');
});

test('what a system or a browser does not take goes out of the name', () => {
  // The mark has what follows it read from right to left, and so a program called "fdp.exe" passes for "exe.pdf".
  expect(newFileName('invoice\u202efdp.exe.pdf', '-pages.pdf')).toBe('invoicefdp.exe-pages.pdf');
  expect(newFileName('line\r\nbreak.pdf', '-pages.pdf')).toBe('line break-pages.pdf');
  expect(newFileName('12/2026: "a\\b" <c|d> *?.pdf', '-pages.pdf')).toBe('12_2026_ _a_b_ _c_d_ __-pages.pdf');
  const [control, direction, broken] = [
    [...Array(0x20).keys(), ...Array.from({ length: 0x21 }, (_, index) => 0x7f + index), 0x2028, 0x2029],
    [0x61c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069],
    [0xd83d, 0xde00, 0xfffe, 0xffff], // Half an emoji, and what stands for no character at all.
  ];
  for (const code of control) expect(newFileName(`a${String.fromCharCode(code)}b.pdf`, '.jpg'), code.toString(16)).toBe('a b.jpg');
  for (const code of [...direction, ...broken]) expect(newFileName(`a${String.fromCharCode(code)}b.pdf`, '.jpg'), code.toString(16)).toBe('ab.jpg');
});

test('a file without a name gets one, and none is hidden', () => {
  for (const name of ['', '.pdf', '..pdf', ' .pdf', '\u202e.pdf', '\u200b.pdf', '\n.pdf', `a${'\u0301'.repeat(200)}.pdf`]) {
    expect(newFileName(name, '-pages.pdf'), JSON.stringify(name)).toBe('file-pages.pdf');
  }
  expect(newFileName('.png', '.jpg')).toBe('file.jpg');
  // A Mac, Linux and Android do not show a file whose name starts with a dot.
  expect(newFileName('.hidden.pdf', '-pages.pdf')).toBe('hidden-pages.pdf');
  expect(newFileName('../../etc/passwd.pdf', '-pages.pdf')).toBe('_.._etc_passwd-pages.pdf');
});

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
