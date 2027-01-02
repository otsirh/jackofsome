import { expect, test } from '@jackofsome/e2e';
import sharp from 'sharp';
import type { lightPng } from '../src/lightPng.ts';
import { writer } from './writer.ts';

test('a light PNG has the very pixels that the browser would write, whatever they are and however much of them is there', async ({ page, site }, { project }) => {
  await site.open('/resize');
  await page.evaluate(await writer('lightPng.ts'));
  const files = await page.evaluate(async () => {
    const write = (globalThis as unknown as { writer: { lightPng: typeof lightPng } }).writer.lightPng;
    const { getImageData, drawImage } = CanvasRenderingContext2D.prototype;
    const fromCard = new WeakSet<CanvasRenderingContext2D>();
    /**
     * As Chromium reads with a graphics card, which the computers that run this do not have: of two numbers that are as near,
     * it takes the other one than for a file. It does so on a canvas in memory too, if what is on that came from the card.
     */
    const withCard = {
      drawImage(this: CanvasRenderingContext2D, ...order: Parameters<typeof drawImage>) {
        if (order[0] instanceof HTMLCanvasElement) fromCard.add(this);
        drawImage.apply(this, order);
      },
      getImageData(this: CanvasRenderingContext2D, ...area: Parameters<typeof getImageData>) {
        const image = getImageData.apply(this, area);
        const { data } = image;
        if (this.getContextAttributes().willReadFrequently && !fromCard.has(this)) return image;
        for (let at = 0; at < data.length; at++) {
          const solid = data[at | 3]!;
          const exact = (Math.round((data[at]! * solid) / 255) * 255) / solid;
          if (at % 4 < 3 && exact % 1 === 0.5) data[at] = Math.floor(exact) + Math.ceil(exact) - data[at]!;
        }
        return image;
      },
    };
    const canvases: Record<string, [settings: CanvasRenderingContext2DSettings, reading: object]> = {
      plain: [{}, {}], 'kept in memory': [{ willReadFrequently: true }, {}], 'on a graphics card': [{}, withCard],
    };
    // They are read in two parts, of which the first one has 874 rows.
    const pictures: Record<string, (context: CanvasRenderingContext2D) => void> = {
      solid(context) {
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, 1200, 1000);
        for (let x = 0; x < 1200; x++) {
          context.fillStyle = `hsl(${x} 80% ${30 + (x % 40)}%)`;
          context.fillText('Rent: 500', x, (x * 37) % 1000);
        }
      },
      // Every color at every strength. Where little of it is there, the browser keeps only a part of what it is.
      'see-through'(context) {
        const every = new ImageData(256, 256);
        for (let at = 0; at < 65_536; at++) every.data.set([at % 256, 255 - (at % 256), (at * 7) % 256, at >> 8], at * 4);
        for (const top of [0, 740]) context.putImageData(every, 300, top);
      },
    };
    const textOf = (file: Blob) => new Promise<string>((done) => {
      const reader = Object.assign(new FileReader(), { onload: () => done((reader.result as string).split(',')[1]!) });
      reader.readAsDataURL(file);
    });
    const files: Record<string, [byBrowser: string, light: string]> = {};
    for (const [kind, [settings, reading]] of Object.entries(canvases)) {
      for (const [picture, draw] of Object.entries(pictures)) {
        const canvas = Object.assign(document.createElement('canvas'), { width: 1200, height: 1000 });
        draw(canvas.getContext('2d', settings)!);
        const byBrowser = await new Promise<Blob | null>((done) => canvas.toBlob(done));
        Object.assign(CanvasRenderingContext2D.prototype, reading);
        files[`${picture}, ${kind}`] = [await textOf(byBrowser!), await textOf((await write(canvas))!)];
        Object.assign(CanvasRenderingContext2D.prototype, { getImageData, drawImage });
      }
    }
    return files;
  });
  for (const [name, both] of Object.entries(files)) {
    const [byBrowser, light] = both.map((file) => Buffer.from(file, 'base64')) as [Buffer, Buffer];
    const [expected, pixels] = await Promise.all([byBrowser, light].map((file) => sharp(file).ensureAlpha().raw().toBuffer())) as [Buffer, Buffer];
    // Of the same canvas, Chrome 109 tells a script and writes into its own PNG what is one apart at most, where something shows through.
    const isSame = pixels.equals(expected) || (project.name === 'chrome109' && pixels.every((part, at) => Math.abs(part - expected[at]!) <= 1));
    expect(isSame, name).toBe(true);
    // Or it would have been compared with itself.
    expect(light.equals(byBrowser), name).toBe(false);
  }
});
