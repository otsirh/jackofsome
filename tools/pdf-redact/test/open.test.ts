import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { changedPages } from '@jackofsome/pdf/changed';
import { describe, expect, test, vi } from 'vitest';
import { attachedInEveryWay } from '../../../packages/pdf/test/attached.ts';
import { damaged, repeated, turnedDown } from '../../../packages/pdf/test/damaged.ts';
import { versions } from '../../../packages/pdf/test/versions.ts';
import { alsoPictures, loadOriginal, redact } from '../src/engine/redact.ts';
import { openPdf } from '../src/open.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

/** The smallest valid JPEG header is enough: only its size is read here. A real picture is drawn in the browser. */
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 20, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9]);
const open = (bytes: Uint8Array) => openPdf(new File([new Uint8Array(bytes)], 'damaged.pdf', { type: 'application/pdf' }));

async function texts(bytes: Uint8Array): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: doc.numPages }, async (_, index) => {
    const { items } = await (await doc.getPage(index + 1)).getTextContent();
    return items.map((item) => ('str' in item ? item.str : '')).join('');
  }));
}

/** In these a page is no object of its own, so nothing tells whether both readers mean the same one. */
const UNNUMBERED = ['a page is written into the list itself', 'there is a page in place of the list', 'there is nothing in the list, and it does not say so'];

describe('a damaged file that opens is also saved, with the picture in place of the right page', () => {
  test.each([...damaged.filter(([what]) => !UNNUMBERED.includes(what)), ...versions, repeated])('%s', async (_, file, shown) => {
    const opened = await open(file);
    for (const [index, { width, height }] of opened.pages.entries()) {
      const original = await loadOriginal({ ...opened, pages: opened.refs });
      // None of the others has anything from under this box that it does not show.
      expect(await alsoPictures(original, opened.doc, new Map([[index, [{ x: 0, y: 0, width, height }]]]))).toEqual([]);
      const result = await redact(original, new Map([[index, { width, height, parts: [{ x: 0, y: 0, width, height, bytes: JPEG }] }]]));
      expect(await texts(result)).toEqual(shown.with(index, ''));
      expect(await changedPages(opened, result, [...shown.keys()].filter((other) => other !== index))).toEqual([]);
    }
    opened.close();
  });
});

test('it is known of an open file whether what is attached to it is still locked, and so would be of no use in the new one', async () => {
  const locked = await open(attachedInEveryWay({ lock: { revision: 4, user: 'secret', onlyFiles: true } }));
  const ordinary = await open(attachedInEveryWay());
  for (const { close } of [locked, ordinary]) close();
  expect([locked, ordinary].map(({ hasLockedFiles }) => hasLockedFiles)).toEqual([true, false]);
});

test.each([
  ...damaged.filter(([what]) => UNNUMBERED.includes(what)),
  ['there is a picture where a value belongs', turnedDown, ['First', 'Second', 'Third']],
])('a file that cannot be saved does not open, so that nobody works on it in vain: %s', async (_, file, shown) => {
  expect(await texts(file)).toEqual(shown);
  await expect(open(file)).rejects.toMatchObject({ reason: 'invalid' });
});
