import { expect, grain, jpeg, leaveRoom, pdf, readPdf, test, type Page } from '@jackofsome/e2e';
import { button } from './atWork.ts';

// What has no room in the store of Chromium goes to the place that a browser keeps for the files of a site (`blobs.ts` in the
// kit). When that is full too, those go that nobody has any more.

test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium makes files that have no room');

/** The next time that something is to go to the other place, there is no room in it before all has gone that nobody has any more. */
const fillUp = async (page: Page) => {
  await page.requestGC();
  await page.evaluate(() => {
    const [folder, writing] = [FileSystemDirectoryHandle.prototype, FileSystemWritableFileStream.prototype];
    const [{ getFileHandle, removeEntry }, { write }] = [folder, writing];
    let asked = '';
    writing.write = () => Promise.reject(new DOMException('Nothing more fits.', 'QuotaExceededError'));
    folder.getFileHandle = function (name, how) {
      return getFileHandle.call(this, (asked = name), how);
    };
    folder.removeEntry = function (name, how) {
      // There is nothing else left to go.
      if (name === asked) writing.write = write;
      return removeEntry.call(this, name, how);
    };
  });
};

test('an archive that the browser is still saving keeps the pictures that are in it', async ({ page, site }) => {
  await page.addInitScript(() => {
    const { createObjectURL } = URL;
    URL.createObjectURL = (file) => {
      const address = createObjectURL.call(URL, file);
      if ((file as Blob).type === 'application/zip') Object.assign(window, { archive: address });
      return address;
    };
  });
  await leaveRoom(page, 30_000);
  await site.open('/resize');
  await site.give([0, 1, 2].map((index) => jpeg(`photo-${index}.jpg`, 600, 400, grain, { quality: 0.9 })));
  const longest = page.getByLabel('Longest side up to');
  const make = async (side: number) => {
    await longest.fill(String(side));
    await expect(page.getByText(`${side} × ${Math.round((side * 2) / 3)}`)).toHaveCount(3);
  };
  await make(540);
  const { bytes } = await site.download(button(page, 'Download all'));
  for (const side of [510, 480, 450]) await make(side);
  await fillUp(page);
  await make(420);
  // A large one takes longer, and on a phone the browser asks the person first.
  const late = await page.evaluate(async () => fetch((window as unknown as { archive: string }).archive).then((answer) => answer.arrayBuffer()).then(({ byteLength }) => byteLength, String));
  expect(late).toBe(bytes.length);
});

test('a PDF can still be opened once that place has been full', async ({ page, site }) => {
  const scan = jpeg('scan.jpg', 1200, 1600, grain, { quality: 0.95 });
  await leaveRoom(page, 600_000);
  await site.open('/pdf-pages');
  await site.give(await pdf('scan.pdf', [{ text: 'Scan', draw: async (sheet, { doc }) => sheet.drawImage(await doc.embedJpg(scan.bytes), { x: 50, y: 50, width: 500, height: 600 }) }]));
  await expect(button(page, 'Download PDF')).toBeVisible();
  await fillUp(page);
  expect((await site.download(button(page, 'Download PDF'))).bytes.length).toBeGreaterThan(600_000);
  // More than one worker reads.
  await site.give(await Promise.all(Array.from({ length: 9 }, (_, index) => pdf(`small-${index}.pdf`, [`Small ${index}`]))));
  await expect(page.getByText('could not open')).toHaveCount(0);
  await expect.poll(async () => (await readPdf(await site.download(button(page, 'Download PDF')))).pages.length, { timeout: 30_000 }).toBe(10);
});

test('the small picture of a photo is still there once that place has been full', async ({ page, site }) => {
  await leaveRoom(page, 100_000);
  await site.open('/pdf-pages');
  await site.give(jpeg('photo.jpg', 900, 600, grain, { quality: 0.9 }));
  await expect(button(page, 'Download PDF')).toBeVisible();
  const picture = page.locator('img.paper');
  const address = await picture.getAttribute('src');
  await fillUp(page);
  await site.download(button(page, 'Download PDF'));
  expect(await page.evaluate(async (address) => fetch(address).then((answer) => answer.blob()).then(({ size }) => size > 0, String), address!)).toBe(true);
});
