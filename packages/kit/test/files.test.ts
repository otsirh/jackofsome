import { afterEach, describe, expect, test, vi } from 'vitest';
import { crc32 } from '../src/crc32.ts';
import { fileType, isWordType, newFileName, NotTextError, readText, realType, uniqueNames, writingOf } from '../src/files.ts';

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

test('a name that Windows keeps for a device gets a sign in front of it', () => {
  // Nothing in such a file can be saved there, nor taken out of a ZIP, whatever follows the first dot.
  for (const name of ['aux', 'CON', 'Prn', 'nul', 'com1', 'COM9', 'lpt5', 'com¹', 'LPT³', 'conin$', 'CONOUT$', 'aux ', 'con.2026', 'nul .a b.c']) {
    expect(newFileName(`${name}.png`, '.jpg'), name).toBe(`_${name}.jpg`);
  }
  expect(newFileName('AUX', '.jpg')).toBe('_AUX.jpg');
  expect(newFileName('con.2026.pdf', '-signed.pdf')).toBe('_con.2026-signed.pdf');
  expect(newFileName(`con.${'x'.repeat(300)}.pdf`, '-signed.pdf')).toBe(`_con.${'x'.repeat(214)}-signed.pdf`);
  // With the new ending it may be another name, and many only look like one of these.
  expect(newFileName('aux.pdf', '-signed.pdf')).toBe('aux-signed.pdf');
  for (const name of ['auxiliary', 'console', 'my aux', 'com', 'com10', 'com¹1', 'lpt', 'a.con', 'nul,', 'conin', 'сon']) {
    expect(newFileName(`${name}.png`, '.jpg'), name).toBe(`${name}.jpg`);
  }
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

test('files that would overwrite each other in one folder get numbers', () => {
  expect(uniqueNames(['a.jpg', 'b.jpg', 'a.jpg', 'A.JPG', 'a.jpg'])).toEqual(['a.jpg', 'b.jpg', 'a (2).jpg', 'A (3).JPG', 'a (4).jpg']);
  expect(uniqueNames(['a.jpg', 'a.jpg', 'a (2).jpg'])).toEqual(['a.jpg', 'a (2).jpg', 'a (2) (2).jpg']);
  expect(uniqueNames(['scan', 'scan'])).toEqual(['scan', 'scan (2)']);
});

test('long names that are cut to the same one get numbers within the same limit', () => {
  // A thousand of them, because the last must not take longer to find than the first.
  const names = uniqueNames(Array.from({ length: 1000 }, (_, index) => newFileName(`${'Снимка от морето '.repeat(10)}${index}.HEIC`, '.jpg')));
  expect(new Set(names).size).toBe(1000);
  expect(names[999]).toMatch(/^Снимка от морето .+ \(1000\)\.jpg$/);
  for (const name of names) expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(230);
});

test('files that macOS or Windows would take for the same one get numbers', () => {
  const pairs = [
    ['й.jpg'.normalize('NFC'), 'й.jpg'.normalize('NFD')], // One letter, or a letter and its accent.
    ['ΟΔΟΣ.jpg', 'οδος.jpg'], ['STRASSE.jpg', 'straße.jpg'], ['STRAẞE.jpg', 'straße.jpg'],
  ] as const;
  for (const [first, second] of pairs) expect(uniqueNames([first, second])).toEqual([first, second.replace('.', ' (2).')]);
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

test('line ends come out as a text box holds them, so that places in the two are the same', async () => {
  const mixed = 'Windows\r\nold Mac\rthe rest\n\r\r\n\n\rend\r';
  const inBox = 'Windows\nold Mac\nthe rest\n\n\n\n\nend\n';
  expect(await readText(new File([mixed], 'a.txt'), 'en')).toBe(inBox);
  expect(await readText(file([0xff, 0xfe, ...[...mixed].flatMap((character) => [character.charCodeAt(0), 0])]), 'en')).toBe(inBox); // UTF-16
  expect(await readText(file([0xd9, 0x0d, 0x0a, 0xe5, 0x0d, 0xf0]), 'bg')).toBe('Щ\nе\nр'); // Windows-1251
  // Other characters that some programs take for line ends are letters to a text box.
  expect(await readText(new File(['a\u2028b\u2029c\u0085d\ve\ff'], 'a.txt'), 'en')).toBe('a\u2028b\u2029c\u0085d\ve\ff');
});

test('line ends stay as they are in the file for whoever has to tell them apart', async () => {
  const mixed = 'Windows\r\nold Mac\rthe rest\n';
  expect(await readText(new File([mixed], 'a.txt'), 'en', { keepLineEnds: true })).toBe(mixed);
});

const MARK = [0xef, 0xbb, 0xbf];
const utf8 = (text: string) => [...new TextEncoder().encode(text)];

test.each([
  ['UTF-8', utf8('Щерьо'), 'bg', { text: 'Щерьо', encoding: 'UTF-8', hasMark: false, isPlain: false }],
  ['UTF-8 with a mark', [...MARK, ...utf8('Щерьо')], 'bg', { text: 'Щерьо', encoding: 'UTF-8', hasMark: true, isPlain: false }],
  // The mark says that it is in Unicode, whatever is in it.
  ['plain letters after a mark', [...MARK, ...utf8('a;b')], 'bg', { text: 'a;b', encoding: 'UTF-8', hasMark: true, isPlain: false }],
  ['plain letters, which are the same in nearly every encoding', utf8('a;b'), 'bg', { text: 'a;b', encoding: 'UTF-8', hasMark: false, isPlain: true }],
  // Only the first one is a mark.
  ['a file that has the mark twice', [...MARK, ...MARK, ...utf8('a;b')], 'bg', { text: '\ufeffa;b', encoding: 'UTF-8', hasMark: true, isPlain: false }],
  ['a file cut off in the middle of a letter', utf8('Здравей, свят').slice(0, -1), 'en', { text: 'Здравей, свя\ufffd', encoding: 'UTF-8', hasMark: false, isPlain: false }],
  ['UTF-16 from Windows', [0xff, 0xfe, 0x61, 0], 'en', { text: 'a', encoding: 'UTF-16LE', hasMark: true, isPlain: false }],
  ['UTF-16 the other way round', [0xfe, 0xff, 0, 0x61], 'en', { text: 'a', encoding: 'UTF-16BE', hasMark: true, isPlain: false }],
  ['the old encoding of Bulgarian', [0xd9, 0xe5, 0xf0, 0xfc, 0xee], 'bg', { text: 'Щерьо', encoding: 'Windows-1251', hasMark: false, isPlain: false }],
  ['the old encoding of Japanese', [0x93, 0xfa, 0x96, 0x7b], 'ja', { text: '日本', encoding: 'Shift_JIS', hasMark: false, isPlain: false }],
  // There the three bytes are three letters, and they stand in the text.
  ['an old encoding that begins with the same bytes', [...MARK, 0xd9, 0xe5, 0xf0, 0xfc, 0xee], 'bg', { text: 'п»їЩерьо', encoding: 'Windows-1251', hasMark: false, isPlain: false }],
] as const)('it is known how a text file is written: %s', async (_, bytes, lang, { text, ...writing }) => {
  const read = file([...bytes]);
  expect(writingOf(read)).toBeUndefined();
  expect(await readText(read, lang)).toBe(text);
  expect(writingOf(read)).toMatchObject(writing);
});

test('two files with the same text and other bytes in them are told apart', async () => {
  const checksum = async (bytes: number[], lang: 'en' | 'ja' = 'en') => {
    const read = file(bytes);
    await readText(read, lang);
    return writingOf(read)!.checksum;
  };
  const cutOff = utf8('Здравей, свят').slice(0, -1);
  expect(await readText(file(cutOff), 'en')).toBe(await readText(file(utf8('Здравей, свя\ufffd')), 'en'));
  expect(await checksum(cutOff)).not.toBe(await checksum(utf8('Здравей, свя\ufffd')));
  expect(await checksum(cutOff)).toBe(await checksum(cutOff));
  // Two makers of computers gave the same sign two places.
  const [nec, ibm] = [[0x81, 0xe6], [0x87, 0x9a]].map((sign) => [0x93, 0xfa, ...sign]);
  expect(await readText(file(nec!), 'ja')).toBe('日∵');
  expect(await readText(file(ibm!), 'ja')).toBe('日∵');
  expect(await checksum(nec!, 'ja')).not.toBe(await checksum(ibm!, 'ja'));
});

test('files that are not text are refused', async () => {
  await expect(readText(file([0x50, 0x4b, 0, 3]), 'en')).rejects.toBeInstanceOf(NotTextError);
});

describe('a text that is longer than one may be in a browser', () => {
  afterEach(() => void vi.restoreAllMocks());

  test.each([
    ['Chrome gives back an empty one, and says nothing', () => ''],
    ['Firefox throws an error', () => { throw new RangeError('allocation size overflow'); }],
  ])('%s', async (_, decode) => {
    vi.spyOn(TextDecoder.prototype, 'decode').mockImplementation(decode);
    for (const bytes of [utf8('one two'), [0xff, 0xfe, 0x6f, 0, 0x6e, 0], [0xf1, 0xf2, 0xf3, 0xf4]]) {
      await expect(readText(file(bytes), 'bg')).rejects.toMatchObject({ reason: 'noRoom' });
    }
  });

  test('an empty file is none of those, whatever mark is in it', async () => {
    for (const mark of [[], [0xef, 0xbb, 0xbf], [0xff, 0xfe], [0xfe, 0xff]]) expect(await readText(file(mark), 'en')).toBe('');
  });
});

test('the type comes from an extension we know, whatever the system says', () => {
  expect(fileType(file([], 'DATA.JSON'))).toBe('application/json');
  expect(fileType(new File([], 'export.csv', { type: 'application/vnd.ms-excel' }))).toBe('text/csv');
  expect(fileType(new File([], 'снимка.png', { type: 'image/png' }))).toBe('image/png');
  // Windows knows HEIC photos only as files.
  expect(fileType(new File([], 'IMG_0042.HEIC', { type: 'application/octet-stream' }))).toBe('image/heic');
  expect(fileType(new File([], 'data.bin', { type: 'application/octet-stream' }))).toBe('application/octet-stream');
  expect(fileType(file([], 'no extension'))).toBe('');
  expect(isWordType(fileType(file([], 'заявление.doc')))).toBe(true);
  expect(isWordType(fileType(file([], 'заявление.pdf')))).toBe(false);
});

test('only what follows a dot is an extension, and only one from the list is known', () => {
  for (const name of ['pages', 'numbers', 'key', 'pdf', 'a.constructor', 'a.toString', '.']) expect(fileType(file([], name)), name).toBe('');
});

describe('what a file really is', () => {
  /** A file that begins like this. Each character is one byte. */
  const starting = (start: string, name: string, type = '') => new File([Uint8Array.from(start, (character) => character.charCodeAt(0))], name, { type });
  /** One part of a ZIP file, with the heading that stands before its content. */
  const part = (name: string, content = '\xb5\x91\x01') => `PK\x03\x04\x14\0\x06\0\x08\0${'\0'.repeat(16)}${String.fromCharCode(name.length)}\0\0\0${name}${content}`;
  const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const PNG = '\x89PNG\r\n\x1a\n\0\0\0\rIHDR';
  const JPEG = '\xff\xd8\xff\xe0\0\x10JFIF\0';
  const TIFF = 'II*\0\x08\0\0\0';
  const WORD = part('[Content_Types].xml') + part('_rels/.rels') + part('word/document.xml');
  const OLD_WORD = `\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1${'\0'.repeat(16)}`;

  const STARTS: Record<string, [start: string, type: string]> = {
    PDF: ['%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj', 'application/pdf'],
    'PDF after an empty line': ['\r\n%PDF-1.4\n1 0 obj', 'application/pdf'],
    'PDF after a mark of UTF-8': ['\xef\xbb\xbf%PDF-1.4\n1 0 obj', 'application/pdf'],
    PNG: [PNG, 'image/png'],
    JPEG: [JPEG, 'image/jpeg'],
    GIF: ['GIF89a\x01\0\x01\0', 'image/gif'],
    WebP: ['RIFF\x24\n\0\0WEBPVP8 ', 'image/webp'],
    BMP: ['BM\x46\n\0\0\0\0\0\0\x36\0\0\0\x28\0', 'image/bmp'],
    AVIF: ['\0\0\0\x20ftypavif\0\0\0\0mif1', 'image/avif'],
    'AVIF that says so only after the general name': ['\0\0\0\x20ftypmif1\0\0\0\0mif1miafavif', 'image/avif'],
    'a photo from an iPhone': ['\0\0\0\x24ftypheic\0\0\0\0mif1', 'image/heic'],
    'a photo from a camera with HEVC': ['\0\0\0\x1cftypmif1\0\0\0\0mif1heix', 'image/heic'],
    RTF: ['{\\rtf1\\ansi\\ansicpg1251 x}', 'application/rtf'],
    Word: [WORD, docx],
    'Word from Google Docs': [part('word/numbering.xml') + part('word/settings.xml'), docx],
    Excel: [part('[Content_Types].xml') + part('_rels/.rels') + part('xl/workbook.xml'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    PowerPoint: [part('[Content_Types].xml') + part('_rels/.rels') + part('ppt/presentation.xml'), 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    'an old Office document': [OLD_WORD, 'application/x-ole-storage'],
    'a document from LibreOffice': [part('mimetype', 'application/vnd.oasis.opendocument.spreadsheet') + part('content.xml'), 'application/vnd.oasis.opendocument.text'],
    'TIFF from a scanner': [TIFF, 'image/tiff'],
    'TIFF from a Mac': ['MM\0*\0\0\0\x08', 'image/tiff'],
  };

  test.each(Object.entries(STARTS))('%s is known without a name that says so', async (_, [start, type]) => {
    // The last three are what browsers and mail programs make of a good name.
    for (const name of ['scan', 'document.bin', 'scan.pdf (1)', 'scan.pdf.download', 'scan.pdf ']) {
      expect(await realType(starting(start, name)), name).toBe(type);
    }
    expect(await realType(starting(start, 'scan', 'application/octet-stream'))).toBe(type);
  });

  test.each(Object.entries(STARTS))('%s is known under a name that says something else', async (_, [start, type]) => {
    for (const [name, claimed] of [['notes.txt', 'text/plain'], ['data.json', 'application/json'], ['contract.pdf', 'application/pdf']]) {
      expect(await realType(starting(start, name!, claimed)), name).toBe(type);
    }
  });

  test('a picture that can be opened is known under the name of one that cannot', async () => {
    expect(await realType(starting(JPEG, 'scan.tiff', 'image/tiff'))).toBe('image/jpeg');
    expect(await realType(starting(PNG, 'logo.svg', 'image/svg+xml'))).toBe('image/png');
  });

  test('a TIFF under the name of another picture is taken for that one: Safari opens it under any name', async () => {
    expect(await realType(starting(TIFF, 'photo.jpg', 'image/jpeg'))).toBe('image/jpeg');
    // Photos as the camera's sensor saw them are TIFF files too.
    expect(await realType(starting(TIFF, 'IMG_0042.CR2', 'image/x-canon-cr2'))).toBe('image/x-canon-cr2');
    expect(await realType(starting(TIFF, 'IMG_0042.CR2'))).toBe('image/tiff');
  });

  test('of an office document the name tells more than how it begins', async () => {
    expect(await realType(starting(OLD_WORD, 'letter.doc', 'application/msword'))).toBe('application/msword');
    expect(await realType(starting(OLD_WORD, 'table.xls'))).toBe('application/vnd.ms-excel');
    // Some programs write such a file and call it a Word one.
    expect(await realType(starting(STARTS.RTF![0], 'letter.doc'))).toBe('application/msword');
    expect(await realType(starting(part('mimetype', 'application/vnd.oasis.opendocument.text'), 'table.ods'))).toBe('application/vnd.oasis.opendocument.spreadsheet');
  });

  test.each([
    ['page.html', 'text/html', '<!doctype html>\n<p>x</p>'],
    ['feed.xml', 'text/xml', '\xef\xbb\xbf<?xml version="1.0"?>\n<a/>'],
    ['config.yaml', '', 'a: 1\nb:\n  - 2\n'],
    ['film.srt', 'application/x-subrip', '1\r\n00:00:01,000 --> 00:00:02,000\r\nHi\r\n'],
    ['table.tsv', 'text/tab-separated-values', 'a\tb\n'],
    ['settings.ini', '', '[1]\r\na=1\r\n'],
    ['quotes', '', '"One", said the other.\n'],
    ['Cargo.lock', '', '[[package]]\nname = "a"\n'],
    ['server.log', '', '[2026-12-25 10:00:00] \x1b[32mstarted\x1b[0m\n'],
    // Systems take it for a film.
    ['code.ts', 'video/mp2t', 'export const a = { b: 1 };\n'],
    ['Makefile', '', 'all:\n\techo\n'],
    ['template', '', '{% if a %}\n{ a: 1 }\n{% endif %}'],
    ['README', '', '\xcf\xf0\xe8\xe2\xe5\xf2'], // Windows-1251
    ['export', '', '\xff\xfe\x1f\x04\n\0'], // UTF-16
    ['events.jsonl', '', '{"a":1}\n{"a":2}\n'],
    ['events.ndjson', 'application/x-ndjson', '{"a":1}\n'],
    // Not one JSON, but one on each line. Many logs are written like that.
    ['app.log', '', '{"level":"info"}\r\n{"level":"warn"}\r\n'],
    // What Apple's programs write is a ZIP file or a folder, never a text.
    ['server.key', '', '-----BEGIN PRIVATE KEY-----\nMIIE\n'],
    ['notes.pages', 'application/vnd.apple.pages', 'Read me first\n'],
    ['data.numbers', '', '1\n2\n'],
  ])('%s is text', async (name, type, content) => {
    expect(await realType(starting(content, name, type))).toBe('text/plain');
  });

  test.each([
    ['map.geojson', 'application/geo+json', '{"type":"Feature"}'],
    ['notebook.ipynb', '', '{\n "cells": []\n}\n'],
    ['answer', '', '\xef\xbb\xbf[\n  {"a": 1},\n  {"a": 2}\n]\n'],
    ['empty.webmanifest', '', '{}'],
    ['names', '', '["one", "two"]'],
    // Where it is broken is for the tool to say.
    ['broken', '', '{"a": 1,}'],
    ['cut-off', '', '{\n  "a": {\n    "b": '],
    ['one-line.map', '', `{"version":3,"mappings":"${'AAAA;'.repeat(2000)}"}`],
  ])('%s is JSON', async (name, type, content) => {
    expect(await realType(starting(content, name, type))).toBe('application/json');
  });

  describe('a drawing (SVG), which is written as text', () => {
    const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20"><path d="M0 0H9"/></svg>';
    const inUtf16 = (text: string, [low, high]: [number, number]) => Array.from(text, (character) => String.fromCharCode(...[low, high].map((shift) => (character.charCodeAt(0) >> shift) & 255))).join('');
    const DRAWINGS: [string, string][] = [
      ['alone', SVG],
      ['after a declaration', `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\r\n${SVG}`],
      ['after an empty line', `\n  ${SVG}`],
      ['after a mark of UTF-8', `\xef\xbb\xbf${SVG}`],
      ['after remarks', `<!-- Generator: a program > 27.0 --><!-- <html> -->\n${SVG}`],
      ['after a doctype', `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n${SVG}`],
      ['after a doctype with rules of its own', `<?xml version="1.0"?>\n<!DOCTYPE svg [\n<!-- it's ]> -->\n<!ENTITY ns "http://example.com/]>">\n<!ELEMENT a (#PCDATA)>\n]>\n${SVG}`],
      ['after a doctype so long that the drawing itself is not seen', `<!DOCTYPE svg PUBLIC "" "" [\n${'<!ENTITY ns "http://example.com/">\n'.repeat(200)}]>\n${SVG}`],
      ['with a prefix', '<svg:svg xmlns:svg="http://www.w3.org/2000/svg"/>'],
      ['in UTF-16', `\xff\xfe${inUtf16(`<?xml version="1.0" encoding="UTF-16"?><!-- \u043c -->${SVG}`, [0, 8])}`],
      ['in the other UTF-16', `\xfe\xff${inUtf16(SVG, [8, 0])}`],
    ];

    test.each(DRAWINGS)('%s', async (_, start) => {
      for (const [name, claimed] of [['logo', ''], ['logo.svg', 'image/svg+xml'], ['logo.svg (1)', 'image/svg+xml'], ['logo.xml', 'text/xml'], ['logo.png', 'image/png'], ['logo.pdf', 'application/pdf'], ['logo', 'application/octet-stream']]) {
        expect(await realType(starting(start, name!, claimed)), name).toBe('image/svg+xml');
      }
    });

    test('stays a text where its name says that this is how it is meant', async () => {
      for (const [name, type] of [['logo.txt', 'text/plain'], ['logo.md', 'text/markdown'], ['logo.csv', 'text/csv']]) {
        expect(await realType(starting(SVG, name!, type)), name).toBe(type);
      }
    });

    test('packed, it goes by its name', () => {
      expect(fileType(file([0x1f, 0x8b], 'logo.svgz'))).toBe('image/svg+xml');
      expect(fileType(new File([], 'LOGO.SVGZ', { type: 'application/gzip' }))).toBe('image/svg+xml');
    });

    test.each([
      ['a web page with a drawing in it', `<!DOCTYPE html>\n<html><body>${SVG}</body></html>`],
      ['a page that is XML', `<?xml version="1.0"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><body>${SVG}</body></html>`],
      ['other XML', '<?xml version="1.0"?>\n<svgs/>'],
      ['other XML with a doctype', `<!DOCTYPE plist PUBLIC "" "">\n<plist version="1.0"/>`],
      ['a text about one', `The file begins with ${SVG}`],
      ['a remark that hides one', `<!-- ${SVG} -->\n<other/>`],
      ['a remark without an end', `<!-- ${SVG}`],
      ['a doctype that says nothing', `<!DOCTYPE`],
    ])('is not found in %s', async (_, start) => {
      expect(await realType(starting(start, 'logo'))).toBe('text/plain');
    });

    test('is looked for in no time, even in a file that is made to take for ever', async () => {
      // Each of these parts could end in many places. Trying them all together would take longer than the world is old.
      for (const start of ['<!-- a --', '<?a ?', '<!DOCTYPE svg [<!-- a --', '<!DOCTYPE a [<?a ?', '<!DOCTYPE a ["'].map((piece) => `${piece}>`.repeat(4096 / (piece.length + 1)))) {
        const before = performance.now();
        await realType(starting(start, 'logo'));
        expect(performance.now() - before, start.slice(0, 20)).toBeLessThan(1000);
      }
    });
  });

  test('text under a name that says something else proves nothing, and the tool for that kind says what is wrong', async () => {
    expect(await realType(starting('<!doctype html><title>Log in</title>', 'invoice.pdf', 'application/pdf'))).toBe('application/pdf');
    expect(await realType(starting('Not found', 'photo.jpg', 'image/jpeg'))).toBe('image/jpeg');
    expect(await realType(starting('Not found', 'photo.jfif', 'image/jpeg'))).toBe('image/jpeg');
    // Pictures written as text are pictures all the same.
    expect(await realType(starting('<svg xmlns="http://www.w3.org/2000/svg"/>', 'logo.svg'))).toBe('image/svg+xml');
    expect(await realType(starting('%!PS-Adobe-3.0 EPSF-3.0\n', 'logo.eps', 'application/postscript'))).toBe('image/x-eps');
    expect(await realType(starting('{"a":1}\n{"a":2}\n', 'data.json'))).toBe('application/json');
    expect(await realType(starting('{"a":1}', 'answer.txt'))).toBe('text/plain');
  });

  test('of what it does not know it says what the system says', async () => {
    expect(await realType(starting('\0\0\0\x18ftypisom\0\0\0\0', 'film.mp4', 'video/mp4'))).toBe('video/mp4');
    expect(await realType(starting(part('photos/password/1.jpg'), 'photos.zip', 'application/zip'))).toBe('application/zip');
    expect(await realType(starting('\x01\x02\x03', 'data.bin'))).toBe('');
    expect(await realType(starting('', 'empty'))).toBe('');
    expect(await realType(starting('', 'empty.png'))).toBe('image/png');
    expect(await realType(starting('\0', 'a.constructor'))).toBe('');
  });

  test('where nothing can be read, as from a folder, the name is all there is', async () => {
    const unreadable = (name: string) => Object.assign(new File([], name), {
      slice: () => ({ arrayBuffer: () => Promise.reject(new DOMException('', 'NotReadableError')) }),
    });
    expect(await realType(unreadable('scan.pdf'))).toBe('application/pdf');
    expect(await realType(unreadable('Letter.pages'))).toBe('application/vnd.apple.pages');
    expect(await realType(unreadable('Photos'))).toBe('');
  });

  test('a long file is not read whole', async () => {
    const long = new File([starting(JPEG, ''), new Uint8Array(100_000)], 'photo');
    const whole = vi.spyOn(long, 'arrayBuffer');
    const part = vi.spyOn(long, 'slice');
    expect(await realType(long)).toBe('image/jpeg');
    expect(whole).not.toHaveBeenCalled();
    expect(part.mock.calls).toEqual([[0, 4096]]);
  });
});

test('a large file is read like any other', async () => {
  const line = 'Ред от дневника\r\n';
  const large = new File([line.repeat(900_000)], 'a.log');
  expect(large.size).toBeGreaterThan(20_000_000);
  expect(await readText(large, 'bg')).toBe(line.repeat(900_000).replaceAll('\r', ''));
  expect(writingOf(large)).toEqual({ encoding: 'UTF-8', hasMark: false, isPlain: false, checksum: crc32(new Uint8Array(await large.arrayBuffer())) });
  expect(await readText(large, 'bg', { keepLineEnds: true })).toBe(line.repeat(900_000));
});
