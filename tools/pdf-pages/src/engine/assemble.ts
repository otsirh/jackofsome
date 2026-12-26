import { degrees, PDFDocument, PDFPage } from '@cantoo/pdf-lib';
import type { PageRef } from '@jackofsome/pdf';
import { attach, attachedTo, type Attached } from '@jackofsome/pdf/attached';
import { addBookmarks, bookmarksTo, type Bookmark } from '@jackofsome/pdf/bookmarks';
import { PageCopier } from '@jackofsome/pdf/copy';
import { keepOnce } from '@jackofsome/pdf/same';
import { leaveBehind } from '@jackofsome/pdf/shared';
import { load, save } from '@jackofsome/pdf/write';
import { SourceError, StillThereError, type Page } from './pages.ts';

export type SourceData =
  /** The password as `openDocument` gives it back, and which object of the file each page is, if all of them can be shown. */
  | { kind: 'pdf'; bytes: Uint8Array; password: string | null; pages?: PageRef[] }
  /** JPEG bytes, already the right way up. */
  | { kind: 'image'; bytes: Uint8Array; width: number; height: number };

/** What a page of a PDF looks like, as a JPEG, and how large the page is in points. */
export interface Picture {
  bytes: Uint8Array;
  width: number;
  height: number;
}

const A4 = [595.28, 841.89] as const;

/**
 * Builds a new PDF from the chosen pages, in this order. Nothing from any other page gets into it. If that cannot be
 * done, because some of them carry a part of another one, it rejects with a `StillThereError` that names them. Then
 * `pictures` may have what such a page looks like, under its id, to be put in its place.
 * The bookmarks that lead to these pages come along, those of each source after those of the one before it. No heading says
 * which file they are from: what it was called on somebody's computer is nowhere in it, so nobody would expect to hand it on.
 * The files that are attached to a document as a whole may tell of any page of it. So they come along only from the
 * sources in `withAttached`, and only if a page of the same one does.
 * Once the signal is aborted, it rejects with the signal's reason as soon as pdf-lib lets go of what it is doing.
 */
export async function assemble(
  sources: ReadonlyMap<string, SourceData>, pages: Page[], signal?: AbortSignal, pictures: ReadonlyMap<string, Picture> = new Map(),
  withAttached: ReadonlySet<string> = new Set(),
): Promise<Uint8Array> {
  signal?.throwIfAborted();
  const result = await PDFDocument.create();
  const copier = new PageCopier(result);
  const ready = new Map<Page, PDFPage>();
  const carrying = new Set<Page>();
  const attached: Attached[] = [];
  const bookmarks: Bookmark<Page>[][] = [];

  for (const id of new Set(pages.map((page) => page.source))) {
    const source = sources.get(id)!;
    if (source.kind === 'image') continue;
    const own = pages.filter((page) => page.source === id);
    const pictured = new Map<number, PDFPage>();
    for (const page of own) {
      const picture = pictures.get(page.id);
      if (!picture) continue;
      const { bytes, width, height } = picture;
      const made = PDFPage.create(result);
      made.setSize(width, height);
      made.drawImage(await result.embedJpg(bytes), { x: 0, y: 0, width, height });
      ready.set(page, made);
      pictured.set(page.index, made);
    }
    try {
      const doc = await load(source.bytes, source.password, { pages: source.pages });
      signal?.throwIfAborted();
      if (withAttached.has(id)) attached.push(...attachedTo(doc));
      // If a page was chosen twice, a bookmark leads to the first of them, so that one is put in last.
      const kept = new Map(own.map((page) => [page.index, page] as const).reverse());
      bookmarks.push(await bookmarksTo(doc, kept, ready));
      signal?.throwIfAborted();
      const still = new Set(await leaveBehind(doc, own.map((page) => page.index), signal));
      const asTheyAre = own.filter((page) => !ready.has(page));
      const copies = copier.copy(doc, asTheyAre.map((page) => page.index), pictured);
      asTheyAre.forEach((page, index) => {
        ready.set(page, copies[index]!);
        if (still.has(page.index)) carrying.add(page);
      });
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
  attach(result, attached);
  await addBookmarks(result, bookmarks.flat(), ready);
  // Photos wait for the saving to be put in. Until then nobody can see that two of them are the same.
  await result.flush();
  // Files made by one program bring the same fonts and the same letterhead, each its own. And a photo may have been added twice.
  await keepOnce(result);
  const bytes = await save(result);
  signal?.throwIfAborted();
  if (carrying.size > 0) throw new StillThereError(pages.filter((page) => carrying.has(page)), bytes);
  return bytes;
}
