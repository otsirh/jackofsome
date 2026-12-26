// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { expect, test, vi } from 'vitest';
import { rawPages, rawPdf } from '../../e2e/src/samples/rawPdf.ts';
import { checkSaving, openDocument, openFile } from '../src/open.ts';
import { locked } from './locked.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

/** A file that says it is locked in this way. Nothing in it really is, but nobody gets that far. */
const lockedBy = (lock: string, trailer = '/Encrypt 8 0 R') => rawPdf('contract.pdf', { ...rawPages(['Contract']), 8: lock }, { trailer: `${trailer} /ID [<30> <30>]` }).bytes;

const swapped = (file: Uint8Array, old: string | RegExp, now: string) => new Uint8Array(Buffer.from(Buffer.from(file).toString('latin1').replace(old, () => now), 'latin1'));

const HASHES = `/O <${'41'.repeat(48)}> /U <${'42'.repeat(48)}> /P -4`;
const CERTIFICATE = '<< /Filter /Adobe.PubSec /SubFilter /adbe.pkcs7.s5 /V 4 /Length 128 /CF << /DefaultCryptFilter << /CFM /AESV2 /Length 16 /Recipients [<30>] >> >> /StmF /DefaultCryptFilter /StrF /DefaultCryptFilter >>';

test.each([
  ['for the owners of certificates', CERTIFICATE],
  ['for the owners of certificates, by an old program', '<< /Filter /Adobe.PubSec /SubFilter /adbe.pkcs7.s4 /V 2 /Length 128 /Recipients [<30>] >>'],
  ['for the owners of certificates, but for its pages', CERTIFICATE.replace(/\/StmF.*>>$/, '/StmF /Identity /StrF /Identity /EFF /DefaultCryptFilter >>')],
  ['by the rights management of Microsoft', '<< /Filter /MicrosoftIRMServices /MicrosoftIRMVersion 1 /PublishingLicense (License) >>'],
  ['by a shop for books', '<< /Filter /EBX_HANDLER /V 4 /Length 128 /CF << /Book << /CFM /AESV2 /Length 16 >> >> /StmF /Book /StrF /Book >>'],
  ['by FileOpen', '<< /Filter /FOPN_fLock /V 1 /Length 40 >>'],
  ['with a password, in the newest way there is (ISO/TS 32003)', `<< /Filter /Standard /V 6 /R 7 /Length 256 ${HASHES} /CF << /StdCF << /CFM /AESV4 /Length 32 >> >> /StmF /StdCF /StrF /StdCF >>`],
  ['with a password, in a way that was never made public', `<< /Filter /Standard /V 3 /R 3 /Length 128 ${HASHES} >>`],
  ['with a password, in a way that does not exist yet', `<< /Filter /Standard /V 9 /R 9 /Length 512 ${HASHES} >>`],
  ['in a way that it does not name', '<< /V 1 >>'],
])('a file that is locked %s is not called damaged', async (_, lock) => {
  await expect(openDocument(lockedBy(lock))).rejects.toMatchObject({ reason: 'other-lock' });
});

test('nor is one that opens, but cannot be saved because nobody here knows its cipher', async () => {
  const file = swapped(locked({ revision: 4, user: new Uint8Array(), owner: new TextEncoder().encode('owner') }), '/AESV2', '/SM4V2');
  // pdf.js looks for the cipher only when it comes to something that is locked, and then shows an empty page.
  const { password, close } = await openDocument(file);
  close();
  await expect(checkSaving(file, password)).rejects.toMatchObject({ reason: 'other-lock' });
});

test.each([
  ['in the trailer itself', lockedBy('null', `/Encrypt ${CERTIFICATE}`)],
  ['in several objects', rawPdf('contract.pdf', { ...rawPages(['Contract']), 8: CERTIFICATE.replace('/Adobe.PubSec', '9 0 R'), 9: '/Adobe.PubSec' }, { trailer: '/Encrypt 8 0 R' }).bytes],
  ['in a file whose list of contents is not where it says', swapped(lockedBy(CERTIFICATE), /startxref\n\d+/, 'startxref\n5')],
  ['in a file that is cut off', swapped(lockedBy(CERTIFICATE), /xref\n0 [^]*trailer\n/, 'trailer\n')],
])('the lock is found also %s', async (_, file) => {
  await expect(openDocument(file)).rejects.toMatchObject({ reason: 'other-lock' });
});

test('what is wrong with a file is still said if it is damaged, and also if it has a lock that is known here', async () => {
  const open = rawPdf('contract.pdf', rawPages(['Contract'])).bytes;
  const withLock = locked({ revision: 4, user: new Uint8Array(), owner: new TextEncoder().encode('owner') });
  for (const file of [open, withLock]) {
    (await openDocument(file)).close();
    // Without a catalog nobody knows where the pages are.
    await expect(openDocument(swapped(file, '/Type /Catalog /Pages 2 0 R', '/Type /Cathedral'))).rejects.toMatchObject({ reason: 'invalid' });
  }
});

test('a file that is locked like this is told from a Word file by what is in it, and not by its name', async () => {
  const file = new File([lockedBy(CERTIFICATE) as Uint8Array<ArrayBuffer>], 'contract.docx');
  await expect(openFile(file)).rejects.toMatchObject({ reason: 'other-lock' });
});
