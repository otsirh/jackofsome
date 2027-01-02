import { expect, jpeg, readCameraNotes, test } from '@jackofsome/e2e';

const NAME = 'Maria Petrova';

/** Taken with a phone that has the name of its owner. It notes that, the place and the time. */
const photo = jpeg('portrait.jpg', 320, 240, '#c03030', { camera: NAME, location: [42.6977, 23.3219], taken: '2026:12:25 10:30:00' });

test('what a camera noted inside a photo does not get into the PDF', async ({ page, site }) => {
  expect(readCameraNotes(photo)).toMatchObject({ camera: NAME, location: [42.6977, 23.3219] });
  await site.open('/pdf-pages');
  await site.drop(photo);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

  expect(saved).not.toHold(NAME);
  // The place is noted in numbers. A JPEG is in a PDF as it is, and begins with these three bytes.
  const bytes = Buffer.from(saved.bytes);
  expect(readCameraNotes({ bytes: bytes.subarray(bytes.indexOf(Buffer.of(0xff, 0xd8, 0xff))) })).toEqual({});
});
