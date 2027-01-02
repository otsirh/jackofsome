import { expect, onTestFinished, test } from 'vitest';
import './ownWorker.ts';
import { rawPdf, stream } from '../../e2e/src/samples/rawPdf.ts';
import { openIt } from './rich.ts';

/** A picture of 2 by 2 dots that is not packed. */
const unpacked = (samples: number[], says: string) => stream(Uint8Array.from(samples), `/Type /XObject /Subtype /Image /Width 2 /Height 2 /BitsPerComponent 8 ${says}`);
const RED = [0, 60, 200, 255, 0, 0, 0, 255, 0, 9, 9, 9];

test.each([
  ['greys', unpacked([0, 60, 200, 255], '/ColorSpace /DeviceGray /Decode [1 0]'), [[255, 255, 255], [195, 195, 195]]],
  ['colours', unpacked(RED, '/ColorSpace /DeviceRGB /Decode [1 0 1 0 1 0]'), [[255, 195, 55], [0, 255, 255]]],
  ['how much is to be seen of a picture', unpacked(RED, '/ColorSpace /DeviceRGB /SMask 6 0 R'), [[0, 60, 200], [255, 60, 60]]],
])('a picture that is not packed is no negative the next time that it is drawn, if its samples are reversed: %s', async (_, picture, colours) => {
  const task = openIt(rawPdf('scan.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R >>',
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    3: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 40 40] /Resources << /XObject << /Scan 5 0 R >> >> /Contents 4 0 R >>',
    4: stream('q 40 0 0 40 0 0 cm /Scan Do Q'),
    5: picture,
    6: unpacked([0, 60, 200, 255], '/ColorSpace /DeviceGray /Decode [1 0]'),
  }).bytes);
  onTestFinished(() => task.destroy());
  const doc = await task.promise;
  const page = await doc.getPage(1);
  for (const time of ['first', 'second', 'third']) {
    const { canvas } = (doc.canvasFactory as { create: (width: number, height: number) => { canvas: HTMLCanvasElement } }).create(40, 40);
    await page.render({ canvas, viewport: page.getViewport({ scale: 1 }) }).promise;
    expect([time, ...[10, 30].map((x) => Array.from(canvas.getContext('2d')!.getImageData(x, 10, 1, 1).data.slice(0, 3)))]).toEqual([time, ...colours]);
    // Otherwise pdf.js would only take out once more what it has of the page.
    page.cleanup();
  }
});
