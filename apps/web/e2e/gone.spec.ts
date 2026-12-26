import { globSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, jpeg, pdf, test, textFile, type TestFile } from '@jackofsome/e2e';

const contract = await pdf('contract.pdf', ['Contract']);
const photo = jpeg('photo.jpg', 40, 30);
const files: Record<string, TestFile> = {
  annotate: photo, diff: textFile('notes.txt', 'Read me first'), json: textFile('data.json', '{"a":1}'),
  'pdf-compress': contract, 'pdf-pages': contract, 'pdf-redact': contract, 'pdf-sign': contract, resize: photo,
};
const UNREADABLE = 'The file could not be read. It may have been moved, deleted or changed since it was chosen. Choose it again.';

test('a file that is gone before it is read is not called damaged, on the home page and in every tool', async ({ page, site, browserName }) => {
  // Nine pages, one after another. While the computer is busy with other things, that can take more than a minute in Firefox.
  test.slow();
  site.expectError(/^console\.error: Error: unreadable/);
  // Safari notes it in the console by itself when a file is not there.
  if (browserName === 'webkit') site.expectError(/^console\.error: Failed to load resource/);
  const folders = globSync('tools/*/manifest.ts', { cwd: resolve(import.meta.dirname, '../../..') });
  expect(Object.keys(files)).toEqual(folders.map((path) => path.split('/')[1]).toSorted());
  for (const [tool, file] of Object.entries({ '': contract, ...files })) {
    await site.open(`/${tool}`);
    const letGo = await site.holdNextFile();
    const takeAway = await site.giveFromDisk(file, page.locator('.dropzone, .text-pane').first());
    await takeAway();
    await letGo();
    await expect(page.getByRole('main').getByRole('alert').first(), tool).toContainText(UNREADABLE);
  }
});
