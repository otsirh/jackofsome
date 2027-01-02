import { afterAll } from 'vitest';

// If nobody gives pdf.js a worker, it takes its own one without a word, and a test would read PDFs in another way than the site.
afterAll(() => {
  const { pdfjsWorker } = globalThis as { pdfjsWorker?: { isOwn?: boolean } };
  if (pdfjsWorker && !pdfjsWorker.isOwn) throw new Error('This test reads PDFs with the plain worker of pdf.js. Have it import `packages/pdf/test/ownWorker.ts`');
});
