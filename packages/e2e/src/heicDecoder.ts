import type { Page } from '@playwright/test';

/** What the site opens HEIC photos with where the browser cannot: the script of a worker, and libheif's program. For `loseFiles`. */
export const HEIC_DECODER = /\/assets\/(heic\.worker|libheif)-/;

/**
 * Only Safari reads HEIC by itself, since version 17. This makes every browser one of the others, among them the Safari
 * of an older iPhone, so that the site has to fetch its decoder. For before the page is opened.
 */
export async function withoutHeic(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const read = window.createImageBitmap;
    window.createImageBitmap = async (...given: [source: ImageBitmapSource]) => {
      if (given[0] instanceof Blob && given[0].type === 'image/heic') throw new DOMException('The source image could not be decoded.', 'InvalidStateError');
      return read(...given);
    };
  });
}
