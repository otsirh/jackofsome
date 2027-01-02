// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { changedPages } from '@jackofsome/pdf/changed';
import fs from 'node:fs/promises';
import { beforeAll, expect, test, vi } from 'vitest';
import { scan, shapes } from '../../../packages/e2e/src/samples/decoded.ts';
import { rawPages, rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { A, L, scanned, SIGNED } from '../../../packages/pdf/test/scans.ts';
import { packedIn, put } from './put.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
// A new file says when it was made.
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T12:00:00Z') });
// What decodes the scans is a file of the site.
const { readFile } = fs;
beforeAll(() => void vi.spyOn(fs, 'readFile').mockImplementation((file, how) =>
  readFile(String(file).replace(/^https:.*\/(?=wasm\/)/, `${process.cwd()}/node_modules/pdfjs-dist/`), how)));

/** Two documents that differ only in what was written by hand on the first page. */
const [FILE, OTHER] = SIGNED.map((signed) => scanned(signed)) as [Uint8Array, Uint8Array];

test('two files that differ only in a signature on the page that is left out give the same new file, and the scan that stays looks as before', async () => {
  // The page is there twice. So one of them has the place that it had in its file, and can be compared with it.
  const [one, other] = await Promise.all([FILE, OTHER].map((file) => put({ file }, [['file', 1], ['file', 1]])));
  expect(Buffer.compare(one!, other!)).toBe(0);
  expect(await changedPages({ bytes: FILE, password: null }, one!, [1])).toEqual([]);
});

test('scans stay as they are where nothing of their file is left out, also beside the same file without a page', async () => {
  const all = await packedIn(FILE);
  expect(await packedIn(await put({ file: FILE }, [['file', 1], ['file', 0]]))).toEqual(all);
  const beside = await packedIn(await put({ whole: FILE, other: FILE }, [['whole', 0], ['other', 1], ['whole', 1]]));
  const alone = await packedIn(await put({ other: FILE }, [['other', 1]]));
  expect(beside).toEqual([...all, ...alone].sort());
  expect(alone.filter((part) => all.includes(part))).toEqual([]);
});

test('of each file that loses a page the scans are looked at by themselves', async () => {
  // The same file twice, and every page of it is there once. But nobody who gets the new one can know which page was in which of them.
  const made = await put({ one: FILE, other: FILE }, [['one', 1], ['other', 0]]);
  expect((await packedIn(made)).filter((part) => part === Buffer.from(shapes(A, L, ...SIGNED[0]!).body).toString('base64'))).toEqual([]);
});

test('scans stay as they are if only pages without the same shapes are left out', async () => {
  const file = rawPdf('scans.pdf', {
    ...rawPages(['', '']), 3: '<< /XObject << /X 20 0 R >> >>', 5: stream('0 0 9 9 re f'), 7: stream('500 0 0 500 40 200 cm /X Do'),
    20: scan(21, 2, [1, 0]), 21: shapes(A, L),
  }).bytes;
  const made = await packedIn(await put({ file }, [['file', 1]]));
  for (const { body } of [scan(21, 2, [1, 0]), shapes(A, L)]) expect(made).toContain(Buffer.from(body).toString('base64'));
});
