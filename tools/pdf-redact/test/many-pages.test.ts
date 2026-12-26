import { expect, test } from 'vitest';
import { rawPdf, stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { outOfSight } from '../src/engine/unseen.ts';

test('what cannot be looked into is told with its pages, also in a file with tens of thousands of them', async () => {
  const count = 30_000;
  const pages = Array.from({ length: count }, (_, index) => 6 + index * 2);
  /** Bytes that are no text. */
  const closed = stream(new Uint8Array(200).fill(1));
  const { bytes } = rawPdf('long.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    // What stands above the pages goes for all of them.
    2: `<< /Type /Pages /Kids [${pages.map((page) => `${page} 0 R`).join(' ')}] /Count ${count} /AF [3 0 R] >>`,
    3: '<< /Type /Filespec /F (plan.dwg) /EF << /F 4 0 R >> >>',
    4: closed,
    ...Object.fromEntries(pages.flatMap((page) => [[page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /PieceInfo << /Odd ${page + 1} 0 R >> >>`], [page + 1, closed]])),
  });
  // To go through the list of all pages, once for each of them, would take minutes.
  const rows = (await outOfSight(bytes, [], () => Promise.reject(new Error('With no text to look for, nothing is opened')))).closed;
  const all = [...pages.keys()];
  expect(rows).toHaveLength(2);
  expect(rows).toContainEqual({ count, pages: all });
  expect(rows).toContainEqual({ name: 'plan.dwg', count: 1, pages: all });
});
