import { decodePDFRawStream, PDFDocument, pdfDocEncodingDecode, PDFRawStream } from '@cantoo/pdf-lib';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { describe, expect, test, vi } from 'vitest';
import { openDocument } from '../src/open.ts';
import { spellings } from '../src/password.ts';
import { load, save } from '../src/write.ts';
import { locked, REVISIONS, TEXT, TITLE } from './locked.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

const utf8 = (text: string) => new TextEncoder().encode(text);
const hex = (digits: string) => new Uint8Array(Buffer.from(digits, 'hex'));

const LONG = 'доста дълга парола, над 127 байта в UTF-8, за да се види къде я режат';

/** What the person types, and what some program wrote down for it when the file was locked. */
const WRITTEN: [typed: string, how: string, bytes: Uint8Array][] = [
  ['secret', 'in ASCII', utf8('secret')],
  ['pässwört', 'in Latin-1', hex('70e4737377f67274')],
  ['pässwört', 'in UTF-8', utf8('pässwört')],
  ['парола', 'in UTF-8', utf8('парола')],
  [LONG, 'in UTF-8', utf8(LONG)],
  ['Žižek – 5 €', 'in PDFDocEncoding', hex('99699e656b2085203520a0')],
  ['zażółć', 'in Windows-1250, as in Polish', hex('7a61bff3b3e6')],
  ['парола', 'in Windows-1251, as in Bulgarian', hex('efe0f0eeebe0')],
  ['œuf à 5 €', 'in Windows-1252, as in French', hex('9c756620e020352080')],
  ['κωδικός', 'in Windows-1253, as in Greek', hex('eaf9e4e9eafcf2')],
  ['şifre ığ', 'in Windows-1254, as in Turkish', hex('fe6966726520fdf0')],
  ['كلمة السر', 'in Windows-1256, as in Arabic', hex('dfe1e3c920c7e1d3d1')],
  ['密码', 'in GBK, as in Chinese', hex('c3dcc2eb')],
  ['パスワード', 'in Shift_JIS, as in Japanese', hex('83708358838f815b8368')],
  ['암호', 'in EUC-KR, as in Korean', hex('becfc8a3')],
  ['парола', 'as the lower half of every character', hex('3f30403e3b30')],
  ['парола', 'as question marks, by a program that knows Western letters only', utf8('??????')],
  // A Mac hands over some letters in two parts, for example in what is copied from the name of a file.
  ['Мой ключ é'.normalize('NFD'), 'whole, but typed with the letters in parts', utf8('Мой ключ é')],
  ['Мой ключ'.normalize('NFD'), 'whole and in Windows-1251, but typed with the letters in parts', hex('cceee920eaebfef7')],
  ['Мой ключ é', 'with the letters in parts, but typed whole', utf8('Мой ключ é'.normalize('NFD'))],
  ['ｐａｓｓ\u00a0№\u200d1', 'the way the standard prepares it (SASLprep)', utf8('pass No1')],
  ['ｐａｓｓ\u00a0№\u200d1', 'as it is, without the preparing', utf8('ｐａｓｓ\u00a0№\u200d1')],
];

/** The title and what the page draws, read back from the file once it was unlocked for writing with this password, and saved. */
async function saved(file: Uint8Array, password: string | null) {
  const doc = await PDFDocument.load(await save(await load(file, password)), { updateMetadata: false });
  const contents = doc.getPage(0).node.Contents() as PDFRawStream;
  return { title: doc.getTitle(), content: Buffer.from(decodePDFRawStream(contents).decode()).toString() };
}

const whole = { title: TITLE, content: expect.stringContaining(TEXT) };

// In revision 6 every try is slow, which is what that revision is for, and a computer with other work makes it slower still.
describe.each(REVISIONS)('a file locked in revision %i', { timeout: 60_000 }, (revision) => {
  const other = utf8('the other password');

  test.each(WRITTEN)('"%s", written %s, opens it and unlocks it for writing', async (typed, _, password) => {
    for (const lock of [{ user: password, owner: other }, { user: other, owner: password }]) {
      const file = locked({ revision, ...lock });
      const opened = await openDocument(file, typed);
      expect((await opened.doc.getMetadata()).info).toMatchObject({ Title: TITLE });
      opened.close();
      expect(await saved(file, opened.password)).toEqual(whole);
    }
  });

  test('its texts stay what they are, whatever characters are in them', async () => {
    // Each of these is two bytes long, and one of the two is a bracket or a backslash.
    const title = 'ЩШ小山\\)(';
    const file = locked({ revision, user: utf8('secret'), owner: other, title });
    const { doc, close } = await openDocument(await save(await load(file, 'secret')));
    expect((await doc.getMetadata()).info).toMatchObject({ Title: title });
    close();
  });

  test('a wrong password is called wrong, in whatever letters', async () => {
    const file = locked({ revision, user: utf8('парола'), owner: other });
    await expect(openDocument(file)).rejects.toMatchObject({ reason: 'password' });
    for (const wrong of ['guess', 'Парола', 'パスワード']) {
      await expect(openDocument(file, wrong), wrong).rejects.toMatchObject({ reason: 'wrong-password' });
    }
  });

  test('opens without a question when it is locked only against changes', async () => {
    const file = locked({ revision, user: utf8(''), owner: utf8('собственик') });
    const opened = await openDocument(file);
    opened.close();
    expect(opened.password).toBe('');
    expect(await saved(file, opened.password)).toEqual(whole);
  });

  test.each([
    ['the description of the file is not locked with the rest', { metadata: false }],
    ['the file has no name of its own', { named: false }],
    ['there are words in it where values belong', { more: '/Foo Bar' }],
  ])('a password opens it and unlocks it for writing also when %s', async (_, odd) => {
    for (const typed of ['', 'secret', 'парола']) {
      const file = locked({ revision, user: utf8(typed), owner: other, ...odd });
      const opened = await openDocument(file, typed);
      opened.close();
      expect(await saved(file, opened.password)).toEqual(whole);
    }
  });
});

/** A file that opens without a password, and is locked in an odd way. */
const odd = (revision: 4 | 5 | 6, texts = true) => locked({ revision, user: utf8(''), owner: utf8('owner'), texts });
const swapped = (file: Uint8Array, old: string, now: string) => new Uint8Array(Buffer.from(Buffer.from(file).toString('latin1').replace(old, now), 'latin1'));
/** From revision 5 on there is only one way to lock a file, so pdf.js does not mind what the file calls it. */
const misnamed = (file: Uint8Array) => swapped(file, '/AESV3', '/AESW3');

/** With its list of contents in a stream, as newer programs write it, but one that does not say what it is. pdf.js does not ask. */
function untold(file: Uint8Array): Uint8Array {
  const [, before, list, says, start] = /^([^]*)xref\n0 8\n([^]*)trailer\n<<([^]*)>>\nstartxref\n(\d+)/.exec(Buffer.from(file).toString('latin1'))!;
  const places = [...list!.matchAll(/(\d+) \d+ [nf]/g)].map(([, at]) => String.fromCharCode(Number(at) && 1, Number(at) >> 8, Number(at) & 255)).join('');
  const stream = `<<${says} /W [1 2 0] /Length ${places.length} >>\nstream\n${places}\nendstream`;
  return new Uint8Array(Buffer.from(`${before}8 0 obj\n${stream}\nendobj\nstartxref\n${start}\n%%EOF\n`, 'latin1'));
}

const DIFFERENT = 'The file locks its pages and its texts in different ways';
const UNKNOWN = 'Not all of the file can be unlocked for writing';

// pdf-lib would unlock the pages in the wrong way or not at all, and they would come out blank without a word.
test.each([
  ['locks its pages and not its texts, in revision 4', odd(4, false), DIFFERENT],
  ['locks its pages and not its texts, in revision 5', odd(5, false), DIFFERENT],
  ['locks its pages and not its texts, in revision 6', odd(6, false), DIFFERENT],
  ['has a wrong name for the way it is locked, in revision 5', misnamed(odd(5)), UNKNOWN],
  ['has a wrong name for the way it is locked, in revision 6', misnamed(odd(6)), UNKNOWN],
  // pdf-lib then does not see how it is locked, or not even that it is.
  ['does not close what it says about its lock', swapped(odd(4), '>>\nendobj\nxref', 'xref'), 'Expected instance of PDFDict'],
  ['does not say what its list of contents is', untold(odd(4)), 'Expected instance of PDFDict'],
])('a file that %s opens, but is not taken for writing', async (_, file, why) => {
  const { doc, close } = await openDocument(file);
  const { items } = await (await doc.getPage(1)).getTextContent();
  const { info } = await doc.getMetadata();
  close();
  expect(items).toMatchObject([{ str: TEXT }]);
  expect(info).toMatchObject({ Title: TITLE });
  await expect(load(file, '')).rejects.toThrow(why);
});

test('a file that spells the word for its lock in another way is locked all the same', async () => {
  const file = swapped(odd(4), '/Encrypt', '/Encr#79pt');
  const { password, close } = await openDocument(file);
  close();
  expect(password).toBe('');
  expect(await saved(file, password)).toEqual(whole);
});

// It may be a copy that a tool made of a locked file.
test.each(['', 'secret'])('a file that is not locked is taken for writing also with a password: "%s"', async (password) => {
  const file = swapped(odd(4), '/Encrypt 7 0 R', '');
  expect((await load(file, password)).getPageCount()).toBe(1);
});

test('the encoding that PDF has of its own is written the way pdf-lib reads it', () => {
  for (let byte = 0; byte <= 0xff; byte++) {
    const sign = pdfDocEncodingDecode(Uint8Array.of(byte));
    if (sign <= '\x7f' || sign === '\ufffd') continue;
    expect(spellings(sign), `${sign} is ${byte}`).toContain(String.fromCharCode(byte < 0x80 ? byte : 0xd800 + byte));
  }
});

test('the file is handed over once, however many ways there are to write the password down', async () => {
  const file = locked({ revision: 3, user: utf8('secret'), owner: utf8('owner') });
  const copies = vi.spyOn(file, 'slice');
  expect(spellings('パスワード').length).toBeGreaterThan(5);
  await expect(openDocument(file, 'パスワード')).rejects.toMatchObject({ reason: 'wrong-password' });
  expect(copies).toHaveBeenCalledTimes(1);
});
