import { expect, rawPages, rawPdf, scan, shapes, stream, test, type Page, type Site, type TestFile } from '@jackofsome/e2e';

const [A, L] = [[0x18, 0x24, 0x42, 0x42, 0x7e, 0x42, 0x42, 0], [0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 0x7e, 0]];

/** Two scanned pages that are made of the same shapes: of two letters on the second one, and of these strokes of a pen at the top of the first one. */
const signed = (...strokes: number[][]) => rawPdf('contract.pdf', {
  ...rawPages(['', '']), 3: '<< /XObject << /X 20 0 R /Y 21 0 R >> >>',
  5: stream('500 0 0 500 40 300 cm /X Do'), 7: stream('0 0.4 0 rg 500 0 0 500 40 300 cm /Y Do'),
  20: scan(22, 2 + strokes.length, strokes.map((_, index) => 2 + index)), 22: shapes(A, L, ...strokes),
  // Painted in green. It is a stencil and not a picture.
  21: stencil(scan(22, 2 + strokes.length, [0, 1, 0], [1, 1])),
});
const stencil = ({ body, dictionary }: ReturnType<typeof scan>) => stream(body, dictionary.replace('/ColorSpace /DeviceGray', '/ImageMask true'));

async function cover(page: Page, site: Site, file: TestFile) {
  await site.open('/pdf-redact');
  await site.drop(file);
  await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [40, 40], [560, 180], 595);
  return site.download(page.getByRole('button', { name: 'Download PDF' }));
}

test('a scanned page does not bring along what was written by hand on another one', async ({ page, site, looks }) => {
  // A new file says when it was made.
  await page.clock.setFixedTime(new Date('2026-01-01T12:00:00Z'));
  const files = [
    signed([0x0c, 0x12, 0x24, 0x58, 0xb1, 0x62, 0x44, 0x38]),
    signed([0x81, 0x42, 0x3c, 0x18, 0x3c, 0x5a, 0x99, 0x66], [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80]),
  ];
  const [one, other] = [await cover(page, site, files[0]!), await cover(page, site, files[1]!)];
  expect(Buffer.from(one.bytes).equals(Buffer.from(other.bytes)), 'the same to the byte').toBe(true);
  expect(await looks.pdf(one, { page: 2 })).toLookLike(await looks.pdf(files[0]!, { page: 2 }));
  // Only the first page became a picture. The second one is still the scan that it was.
  await expect(page.getByRole('status')).toContainText('1 page is now a picture');
  await expect(page.getByRole('status')).not.toContainText('more page');
});
