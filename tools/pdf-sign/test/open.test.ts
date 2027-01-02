import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { changedPages } from '@jackofsome/pdf/changed';
import { describe, expect, test, vi } from 'vitest';
import { damaged, lacking, overlooked, repeated, turnedDown, unwritable } from '../../../packages/pdf/test/damaged.ts';
import { versions } from '../../../packages/pdf/test/versions.ts';
import { exportPdf, type LeftOutError } from '../src/engine/export.ts';
import { openPdf } from '../src/engine/open.ts';
import type { TextItem } from '../src/engine/types.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });

const font = new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));
const open = (bytes: Uint8Array) => openPdf(new File([new Uint8Array(bytes)], 'damaged.pdf', { type: 'application/pdf' }));

async function texts(bytes: Uint8Array): Promise<string[]> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: doc.numPages }, async (_, index) => {
    const { items } = await (await doc.getPage(index + 1)).getTextContent();
    return items.map((item) => ('str' in item ? item.str : '')).join('');
  }));
}

/** Of these pdf.js draws no page at all, although it can say what is written there. */
const UNDRAWN = ['something in a pack cannot be read, and what a page draws comes after it', 'a pack is not in the order in which it says that it is'];

describe('a damaged file that opens is also saved, with what was put on each page', () => {
  test.each([...damaged, ...versions, repeated, ...lacking, ...overlooked])('%s', async (what, file, shown) => {
    const opened = await open(file);
    opened.close();
    const items = opened.pages.map((_, page): TextItem => ({ id: `${page}`, kind: 'text', page, x: 60, y: 60, text: `, signed on ${page + 1}`, size: 12 }));
    const signed = async (items: TextItem[]) => {
      const made = exportPdf({ ...opened, changes: {}, items, loadFont: async () => font, lang: 'en' });
      if (!UNDRAWN.includes(what)) return made;
      // Then nobody sees there what was put on it either. The person is told so, and can have the file all the same.
      const { unseenOn, bytes } = await made.catch((error: unknown) => error) as LeftOutError;
      expect(unseenOn).toEqual(items.map(({ page }) => page));
      return bytes;
    };
    expect(await texts(await signed(items))).toEqual(shown.map((text, index) => `${text}, signed on ${index + 1}`));
    // The pages with nothing put on them look as they did.
    expect(await changedPages(opened, await signed([items[0]!]), [...shown.keys()].slice(1))).toEqual([]);
  });
});

test.each([
  ['', turnedDown, 'Second'],
  [' with all the pages that are shown', unwritable, ''],
])('a file that cannot be saved%s does not open, so that nobody works on it in vain', async (_, file, second) => {
  expect(await texts(file)).toEqual(['First', second, 'Third']);
  await expect(open(file)).rejects.toMatchObject({ reason: 'invalid' });
});
