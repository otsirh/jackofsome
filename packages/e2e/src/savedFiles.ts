import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { expect } from './expect.ts';
import type { TestFile } from './files.ts';
import { Look } from './looks.ts';

/** How wide a page of A4 is, in points. */
export const PAPER = 595;

/** A picture, read by something that is no browser: an old one, or an iPhone, would be asked about itself. */
export async function read({ bytes }: Pick<TestFile, 'bytes'>, width?: number): Promise<Look> {
  const { data, info } = await sharp(bytes).resize({ width }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return new Look(info.width, info.height, data);
}

/** A page of a PDF as the tool shows it, a pixel for each point. It is drawn once it has this colour. */
export async function seeDrawn(sheet: Locator, color: string): Promise<Look> {
  // It is drawn only when it comes into sight.
  await sheet.scrollIntoViewIfNeeded();
  const canvas = sheet.locator('canvas').first();
  let look: Look | undefined;
  await expect.poll(async () => {
    const address = await canvas.evaluate((drawn: HTMLCanvasElement) => drawn.toDataURL());
    look = await read({ bytes: Buffer.from(address.slice(address.indexOf(',') + 1), 'base64') }, PAPER);
    return look.find(color, 40) !== null;
  }, `${color} on the page`).toBe(true);
  return look!;
}

/** A page of a saved PDF as somebody sees it who opens the file again. */
export async function reopen(page: Page, { name, bytes }: TestFile, color: string, number = 1): Promise<Look> {
  const other = await page.context().newPage();
  await other.goto('/pdf-redact');
  await other.locator('main input[type=file]').first().setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
  const look = await seeDrawn(other.getByRole('region', { name: `Page ${number}`, exact: true }), color);
  await other.close();
  return look;
}
