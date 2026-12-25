import { expect, jpeg, quarters, rawPages, rawPdf, stream, test } from '@jackofsome/e2e';

const NAME = 'Maria Petrova';

/** Taken with a phone that was held on its side and has the name of its owner. It notes that, the place, and which colours are meant. */
const photo = jpeg('portrait.jpg', 120, 160, quarters('#e04030', '#30a050', '#3050e0', '#e0c040'), { orientation: 6, displayP3: true, location: [42.6977, 23.3219], camera: NAME });

/** The first page shows the photo, which is in the file as it came from the camera. The name is written on the second. */
const report = rawPdf('report.pdf', {
  ...rawPages(['', NAME]),
  3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Photo 8 0 R >> >>',
  5: stream('q 320 0 0 240 100 300 cm /Photo Do Q'),
  8: stream(photo.bytes, '/Type /XObject /Subtype /Image /Width 160 /Height 120 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode'),
});

test('what a camera noted inside a photo does not get into the new file, and the photo looks as it did', async ({ page, site, looks }) => {
  expect(report).toHold(NAME);
  await site.open('/pdf-redact');
  await site.drop(report);
  await site.drag(page.getByRole('region', { name: 'Page 2', exact: true }), [50, 70], [250, 115], 595);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  expect(saved).not.toHold(NAME);
  await expect(page.getByRole('status')).toContainText(/The new file was searched .* It is not there:/);
  expect(await looks.pdf(saved)).toLookLike(await looks.pdf(report), { within: 0 });
});
