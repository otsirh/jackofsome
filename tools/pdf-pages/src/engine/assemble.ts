import { degrees, PDFDocument, type PDFPage } from '@cantoo/pdf-lib';
import type { PageRef } from '@jackofsome/pdf';
import { PageCopier } from '@jackofsome/pdf/copy';
import { load } from '@jackofsome/pdf/write';
import { SourceError, type Page } from './pages.ts';

export type SourceData =
  /** The password as `openDocument` gives it back, and which object of the file each page is, if all of them can be shown. */
  | { kind: 'pdf'; bytes: Uint8Array; password: string | null; pages?: PageRef[] }
  /** JPEG bytes, already the right way up. */
  | { kind: 'image'; bytes: Uint8Array; width: number; height: number };

const A4 = [595.28, 841.89] as const;

/**
 * Builds a new PDF from the chosen pages, in this order. Nothing from any other page gets into it.
 * Once the signal is aborted, it rejects with the signal's reason as soon as pdf-lib lets go of what it is doing.
 */
export async function assemble(sources: ReadonlyMap<string, SourceData>, pages: Page[], signal?: AbortSignal): Promise<Uint8Array> {
  signal?.throwIfAborted();
  const result = await PDFDocument.create();
  const copier = new PageCopier(result);
  const ready = new Map<Page, PDFPage>();

  for (const id of new Set(pages.map((page) => page.source))) {
    const source = sources.get(id)!;
    if (source.kind === 'image') continue;
    const own = pages.filter((page) => page.source === id);
    try {
      const doc = await load(source.bytes, source.password, { pages: source.pages });
      signal?.throwIfAborted();
      const copies = copier.copy(doc, own.map((page) => page.index));
      own.forEach((page, index) => ready.set(page, copies[index]!));
    } catch (error) {
      signal?.throwIfAborted();
      throw new SourceError(id, { cause: error });
    }
  }

  for (const choice of pages) {
    const source = sources.get(choice.source)!;
    let page = ready.get(choice);
    if (page) {
      result.addPage(page);
    } else if (source.kind === 'image') {
      page = result.addPage(source.width > source.height ? [A4[1], A4[0]] : [...A4]);
      const scale = Math.min(page.getWidth() / source.width, page.getHeight() / source.height);
      const width = source.width * scale;
      const height = source.height * scale;
      const image = await result.embedJpg(source.bytes);
      page.drawImage(image, { x: (page.getWidth() - width) / 2, y: (page.getHeight() - height) / 2, width, height });
    }
    page!.setRotation(degrees((page!.getRotation().angle + choice.turn) % 360));
  }

  copier.finish();
  const bytes = await result.save({ updateFieldAppearances: false });
  signal?.throwIfAborted();
  return bytes;
}
