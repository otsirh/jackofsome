import { expect, rawPdf, stream, test } from '@jackofsome/e2e';

const WIDTH = 70_000;
const picture = (width: number, height: number, sample: number[], says: string) =>
  stream(Uint8Array.from({ length: width * height * sample.length }, (_, index) => sample[index % sample.length]!), `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8 ${says}`);

/** Above, greys that are reversed. Below, a picture that is too wide for a canvas of any browser. Neither is packed. */
const scans = rawPdf('scans.pdf', {
  1: '<< /Type /Catalog /Pages 2 0 R >>',
  2: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 400 400] /Resources << /XObject << /Grey 6 0 R /Wide 7 0 R >> >> >>',
  3: '<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>',
  4: '<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>',
  5: stream('q 400 0 0 200 0 200 cm /Grey Do Q q 400 0 0 200 0 0 cm /Wide Do Q'),
  6: picture(40, 20, [40], '/ColorSpace /DeviceGray /Decode [1 0]'),
  7: picture(WIDTH, 2, [220, 40, 30], '/ColorSpace /DeviceRGB'),
});

// pdf.js changed the samples where they lie, and here that is in the file itself.
test('pictures that are not packed have the same colours on every page and in every size', async ({ page, site, looks }) => {
  await site.open('/pdf-sign');
  await site.drop(scans);
  const zoom = page.getByRole('button', { name: 'Zoom in' });
  for (const size of ['as it is opened', 'larger', 'larger still', 'larger once more']) {
    for (const name of ['Page 1', 'Page 2']) {
      const paper = page.getByRole('region', { name, exact: true });
      await paper.scrollIntoViewIfNeeded();
      await expect.poll(async () => {
        const look = await looks.screen(paper);
        return [0.25, 0.75].map((down) => look.at(look.width / 2, look.height * down));
      }, `${name}, ${size}`).toEqual(['#d7d7d7', '#dc281e']);
    }
    await zoom.click();
  }
});
