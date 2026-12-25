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

  test.each(['secret', 'парола'])('"%s" opens it also when the description of the file is not locked with the rest', async (typed) => {
    const file = locked({ revision, user: utf8(typed), owner: other, metadata: false });
    const opened = await openDocument(file, typed);
    opened.close();
    expect(await saved(file, opened.password)).toEqual(whole);
  });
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
