import { resolve } from 'node:path';
import { build, type Rolldown } from 'vite';
import { expect, png, quarters, test } from '@jackofsome/e2e';
import type { encode, OutputType } from '../src/scale.ts';

const COLORS = quarters('#c03030', '#30a050', '#3050c0', '#e0c040');

test('no picture waits until the page has nothing else to do', async ({ page, site }) => {
  await site.open('/resize');
  await page.evaluate(() => {
    // From now on there always is something: every message that the page gets from itself sends the next one.
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => port2.postMessage(null);
    port2.postMessage(null);
  });
  await site.drop(Array.from({ length: 20 }, (_, number) => png(`${number}.png`, 300, 200, COLORS)));
  // Each of them is written twice, once for the list. A second every time, as Chromium would have it, makes forty of them.
  await expect(page.getByRole('button', { name: /^Download: /, disabled: false })).toHaveCount(20);
});

/** What the tools have their pictures written with, for the page itself. No tool asks it for all that it has to get right. */
async function writer(): Promise<string> {
  const [{ output }] = (await build({
    configFile: false,
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, target: 'es2023', lib: { entry: resolve(import.meta.dirname, '../src/scale.ts'), name: 'writer', formats: ['iife'] } },
  })) as [Rolldown.RolldownOutput];
  return `${output[0].code}; void (globalThis.writer = writer);`;
}

test('a file is the same, byte for byte, as the one that the page would write', async ({ page, site, browserName }) => {
  await site.open('/resize');
  await page.evaluate(await writer());
  const { different, byPage } = await page.evaluate(async () => {
    const { encode: write } = (globalThis as unknown as { writer: { encode: typeof encode } }).writer;
    const { toBlob } = HTMLCanvasElement.prototype;
    let isAsked = false;
    HTMLCanvasElement.prototype.toBlob = function (...order) {
      isAsked = true;
      toBlob.apply(this, order);
    };
    const canvases: Record<string, CanvasRenderingContext2DSettings> = {
      plain: {}, 'without alpha': { alpha: false }, 'kept in memory': { willReadFrequently: true }, 'in P3': { colorSpace: 'display-p3' },
    };
    const pictures: Record<string, (context: CanvasRenderingContext2D) => void> = {
      solid(context) {
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, 320, 240);
        for (let x = 0; x < 320; x++) {
          context.fillStyle = `hsl(${x} 80% ${30 + (x % 40)}%)`;
          context.fillText('Rent: 500', x, (x * 37) % 240);
        }
      },
      // Every colour at every strength. Where little of it is there, the browser keeps only a part of what it is.
      'see-through'(context) {
        for (let x = 0; x < 320; x += 2) {
          for (let y = 0; y < 240; y += 2) {
            context.fillStyle = `rgb(${(x * 7) % 256} ${(y * 5) % 256} ${(x * y) % 256} / ${y / 240})`;
            context.fillRect(x, y, 2, 2);
          }
        }
      },
    };
    const orders: [type: OutputType, quality?: number][] = [['image/png'], ['image/jpeg'], ['image/jpeg', 0.85], ['image/webp', 0.85]];

    const contentOf = async (file: Blob | null) => file && `${file.type}: ${new Uint8Array(await file.arrayBuffer()).join()}`;
    const different: string[] = [];
    const byPage: string[] = [];
    for (const [kind, settings] of Object.entries(canvases)) {
      for (const [picture, draw] of Object.entries(pictures)) {
        const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 240 });
        draw(canvas.getContext('2d', settings)!);
        for (const [type, quality] of orders) {
          const made = await new Promise<Blob | null>((done) => toBlob.call(canvas, done, type, quality));
          // Safari does not write WebP, and makes a PNG in its place. That is no answer.
          const expected = made?.type === type ? made : null;
          isAsked = false;
          const file = await write(canvas, type, quality);
          if (isAsked) byPage.push(`${kind}, ${type}`);
          if (await contentOf(file) !== await contentOf(expected)) different.push(`${picture}, ${kind}, ${type} ${quality ?? ''}`);
        }
      }
    }
    return { different, byPage };
  });
  expect(different).toEqual([]);
  // Or it would have been compared with itself. Only Chromium keeps a page waiting, and not for WebP.
  if (browserName === 'chromium') expect(byPage.filter((file) => !file.endsWith('webp'))).toEqual(Array(2).fill('without alpha, image/png'));
  else expect(byPage).toHaveLength(32);
});

test('where only a worker gets other pixels than the ones drawn, none of them comes into a file', async ({ page, site, looks }) => {
  // Protected against websites that tell people apart by their drawings, a browser may treat the two differently.
  await page.addInitScript(() => {
    const spoil = () => {
      const { convertToBlob } = OffscreenCanvas.prototype;
      OffscreenCanvas.prototype.convertToBlob = function (options) {
        const other = new OffscreenCanvas(this.width, this.height);
        other.getContext('2d')!.fillRect(0, 0, this.width, this.height);
        return convertToBlob.call(other, options);
      };
    };
    const make = URL.createObjectURL;
    // It goes first in every worker. The site starts them all from a script made in the page.
    URL.createObjectURL = (thing) => {
      const isScript = thing instanceof Blob && thing.type === 'text/javascript';
      return make.call(URL, isScript ? new Blob([`(${spoil})();`, thing], { type: thing.type }) : thing);
    };
  });
  await site.open('/resize');
  const original = png('picture.png', 300, 200, COLORS);
  await site.drop(original);
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(await looks.picture(saved)).toLookLike(await looks.picture(original), { within: 0 });
});
