import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import type * as Pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { forPage, type TestFile } from './files.ts';
import { PDFJS_FOLDER } from './readPdf.ts';
import { parseColor } from './samples/pictures.ts';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A picture as the browser shows it, pixel by pixel, counted from the top left corner. */
export class Look {
  /** Four bytes for each pixel: red, green, blue and how solid it is. */
  constructor(readonly width: number, readonly height: number, readonly pixels: Uint8Array) {}

  /** The colour of one pixel, as `#rrggbb`, or `#rrggbbaa` if it lets through what is behind. */
  at(x: number, y: number): string {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) throw new Error(`There is no pixel ${x}, ${y} in a picture of ${this.width} by ${this.height}`);
    const from = (Math.floor(y) * this.width + Math.floor(x)) * 4;
    const color = `#${Buffer.from(this.pixels.subarray(from, from + 4)).toString('hex')}`;
    return color.endsWith('ff') ? color.slice(0, 7) : color;
  }

  /** The smallest box around everything in this colour, give or take `within` in each channel, or null if there is none. */
  find(color: string, within = 8): Box | null {
    const wanted = parseColor(color);
    let [left, top, right, bottom] = [this.width, this.height, -1, -1];
    for (let y = 0, at = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, at += 4) {
        if (difference(this.pixels, at, wanted, 0) > within) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = y;
      }
    }
    return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
  }

  /** How far its most colourful pixel is from gray: the most that two of its red, green and blue differ by. */
  farFromGray(): number {
    let most = 0;
    for (let at = 0; at < this.pixels.length; at += 4) {
      const color = this.pixels.subarray(at, at + 3);
      most = Math.max(most, Math.max(...color) - Math.min(...color));
    }
    return most;
  }

  /** A part of it, to compare or to search on its own. */
  part({ x, y, width, height }: Box): Look {
    if (x < 0 || y < 0 || x + width > this.width || y + height > this.height) throw new Error(`A picture of ${this.width} by ${this.height} has no such part: ${JSON.stringify({ x, y, width, height })}`);
    const pixels = new Uint8Array(width * height * 4);
    for (let row = 0; row < height; row++) {
      const from = ((y + row) * this.width + x) * 4;
      pixels.set(this.pixels.subarray(from, from + width * 4), row * width * 4);
    }
    return new Look(width, height, pixels);
  }
}

/** The most that two pixels differ by in any of their four channels. */
export function difference(a: Uint8Array, atA: number, b: Uint8Array, atB: number): number {
  let most = 0;
  for (let channel = 0; channel < 4; channel++) most = Math.max(most, Math.abs(a[atA + channel]! - b[atB + channel]!));
  return most;
}

const HOME = 'http://looks.test/';
const STAND_INS = join(import.meta.dirname, '../../pdf/src/standIns.ts');
const TYPES: Record<string, string> = { '.mjs': 'text/javascript', '.wasm': 'application/wasm' };

/**
 * Shows files in the browser that is being tested, on a page of its own that has nothing to do with the site.
 * pdf.js draws there with the same code as in the site, so compare two looks, and not a look with a file.
 */
export class Looks {
  private context: Promise<BrowserContext> | undefined;
  private canvas: Promise<Page> | undefined;
  private reader: Promise<Page> | undefined;

  constructor(private readonly browser: Browser) {}

  /** A picture as the browser shows it: turned the way its camera says, and with the colours in sRGB. */
  async picture(file: Pick<TestFile, 'bytes'>): Promise<Look> {
    const page = await (this.canvas ??= this.newPage());
    return toLook(await page.evaluate(async (bytes) => {
      const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]));
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const { width, height, data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      return { width, height, pixels: new Uint8Array(data.buffer) };
    }, forPage(file)));
  }

  /** What a part of the site shows on the screen. Text on it differs from one browser and system to the next. */
  async screen(part: Locator): Promise<Look> {
    return this.picture({ bytes: await part.screenshot({ scale: 'css' }) });
  }

  /** What a canvas of the site holds, to the last pixel, also where something lies over it. */
  async drawnOn(canvas: Locator): Promise<Look> {
    return this.picture({
      bytes: await canvas.evaluate((canvas: HTMLCanvasElement) => new Promise<Uint8Array>((resolve) => {
        canvas.toBlob(async (blob) => resolve(new Uint8Array(await blob!.arrayBuffer())));
      })),
    });
  }

  /**
   * A page of a PDF, the first if `page` is left out. At `scale` 1 a point is a pixel. For a font that is not in the file, the
   * browser takes one of its own, and `lang` is the language that it goes by.
   */
  async pdf(
    file: Pick<TestFile, 'bytes'>,
    { page: number = 1, scale = 1, password, lang }: { page?: number; scale?: number; password?: string; lang?: string } = {},
  ): Promise<Look> {
    const page = await (this.reader ??= this.newReader());
    return toLook(await page.evaluate(async ({ bytes, number, scale, password, lang }) => {
      const { pdfjs } = window as unknown as { pdfjs: typeof Pdfjs };
      const task = pdfjs.getDocument({ data: bytes, password, cMapUrl: '/cmaps/', standardFontDataUrl: '/standard_fonts/', wasmUrl: '/wasm/', iccUrl: '/iccs/' });
      const page = await (await task.promise).getPage(number);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      if (lang) canvas.lang = lang;
      // By itself, pdf.js takes one that is not see-through, and on that Linux and Windows give black letters coloured edges.
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      await page.render({ canvas, viewport }).promise;
      const { width, height, data } = context.getImageData(0, 0, canvas.width, canvas.height);
      await task.destroy();
      return { width, height, pixels: new Uint8Array(data.buffer) };
    }, { bytes: forPage(file), number, scale, password, lang }));
  }

  async close(): Promise<void> {
    await (await this.context)?.close();
  }

  private async newPage(): Promise<Page> {
    this.context ??= this.browser.newContext({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
    const page = await (await this.context).newPage();
    await page.route(`${HOME}**`, (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Looks</title>' });
      if (pathname === '/stand-ins.js') return standIns().then((body) => route.fulfill({ contentType: 'text/javascript', body }));
      return route.fulfill({ path: join(PDFJS_FOLDER, pathname), contentType: TYPES[extname(pathname)] ?? 'application/octet-stream' });
    });
    await page.goto(HOME);
    return page;
  }

  /** Only for the tests that need it: pdf.js is large. With the worker's code at hand it does the work in the page. */
  private async newReader(): Promise<Page> {
    const page = await this.newPage();
    await page.addScriptTag({
      type: 'module',
      // Before pdf.js an old browser needs what the site gives it there, too.
      content: `if (!Promise.withResolvers) await import('/stand-ins.js');
        await import('/legacy/build/pdf.worker.mjs'); window.pdfjs = await import('/legacy/build/pdf.mjs');`,
    });
    await page.waitForFunction(() => 'pdfjs' in window);
    return page;
  }
}

/** Only an old browser asks for them, so vite is loaded only then. */
async function standIns(): Promise<string> {
  const { transformWithOxc } = await import('vite');
  return (await transformWithOxc(readFileSync(STAND_INS, 'utf8'), STAND_INS, { target: 'es2023' })).code;
}

const toLook = ({ width, height, pixels }: { width: number; height: number; pixels: Uint8Array }) => new Look(width, height, pixels);
