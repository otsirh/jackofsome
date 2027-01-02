import { degrees, PDFDocument, type PDFPage } from '@cantoo/pdf-lib';
import { untilHere } from '@jackofsome/kit';
import type { PageRef } from '@jackofsome/pdf';
import { attach, attachedTo, type Attached } from '@jackofsome/pdf/attached';
import { addBookmarks, bookmarksTo, type Bookmark } from '@jackofsome/pdf/bookmarks';
import { PageCopier, type Went } from '@jackofsome/pdf/copy';
import { keepOnce } from '@jackofsome/pdf/same';
import { leaveBehind } from '@jackofsome/pdf/shared';
import { StructureCopier } from '@jackofsome/pdf/structure';
import { load, pageFor, save } from '@jackofsome/pdf/write';
import { SourceError, StillThereError, type Page } from './pages.ts';
import { paperFor } from './photo.ts';

export type SourceData =
  /** The password as `openDocument` gives it back, and which object of the file each page is, if all of them can be shown. */
  | { kind: 'pdf'; bytes: Uint8Array; password: string | null; pages?: PageRef[] }
  /** How many pixels it has, and the parts that it is stored in, each drawn over the ones before it. */
  | { kind: 'image'; width: number; height: number; parts: Part[] };

/** Of a picture, in its pixels from the upper left corner. */
export interface Part {
  /** A JPEG, already the right way up. */
  bytes: Uint8Array;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What a page of a PDF looks like, as a JPEG, and how large the page is in points. */
export interface Picture {
  bytes: Uint8Array;
  width: number;
  height: number;
}

/** This brings pdf.js along. Whoever joins photos, or leaves out nothing, can do without. */
const loadCutting = async () => ({ ...(await import('@jackofsome/pdf/fonts')), ...(await import('@jackofsome/pdf/scans')) });

/**
 * Builds a new PDF from the chosen pages, in this order. Nothing from any other page gets into it. If that cannot be
 * done, because some of them carry a part of another one, it rejects with a `StillThereError` that names them. Then
 * `pictures` may have what such a page looks like, under its id, to be put in its place.
 * Where a page of a file is left out, the fonts of the others have only the letters that these show, and scans that were made
 * of the same shapes as some of the left out get dots of their own. Of any other file both stay as they are.
 * The bookmarks that lead to these pages come along, those of each source after those of the one before it. No heading says
 * which file they are from: what it was called on somebody's computer is nowhere in it, so nobody would expect to hand it on.
 * The files that are attached to a document as a whole may tell of any page of it. So they come along only from the
 * sources in `withAttached`, and only if a page of the same one does.
 * A form may not do by itself any more all that it did, such as adding up a total of which a part is on a page that was left
 * out. `onStopped` is told the pages on which that is so, if there are any.
 * Once the signal is aborted, it rejects with the signal's reason as soon as pdf-lib lets go of what it is doing.
 */
export async function assemble(
  sources: ReadonlyMap<string, SourceData>, pages: Page[], signal?: AbortSignal, pictures: ReadonlyMap<string, Picture> = new Map(),
  withAttached: ReadonlySet<string> = new Set(), onStopped?: (pages: Page[]) => void,
): Promise<Uint8Array> {
  signal?.throwIfAborted();
  const result = await PDFDocument.create();
  const copier = new PageCopier(result);
  const structure = new StructureCopier(result);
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
      const made = pageFor(result, { width, height });
      made.drawImage(await result.embedJpg(bytes), { x: 0, y: 0, width, height });
      ready.set(page, made);
      pictured.set(page.index, made);
    }
    try {
      const doc = await load(source.bytes, source.password, { pages: source.pages, givenUp: signal });
      signal?.throwIfAborted();
      if (withAttached.has(id)) attached.push(...attachedTo(doc));
      // If a page was chosen twice, a bookmark leads to the first of them, so that one is put in last.
      const kept = new Map(own.map((page) => [page.index, page] as const).reverse());
      bookmarks.push(await bookmarksTo(doc, kept, ready));
      signal?.throwIfAborted();
      const still = new Set(await leaveBehind(doc, own.map((page) => page.index), signal));
      const asTheyAre = own.filter((page) => !ready.has(page));
      const indexes = asTheyAre.map((page) => page.index);
      // The file may list one page in several places. And one that is there as a picture is not gone: everybody can see what it says.
      const all = doc.getPages();
      const staying = new Set(own.map((page) => all[page.index]));
      const gone = doc.getPageIndices().filter((index) => !staying.has(all[index]));
      const cutting = gone.length > 0 ? await untilHere(loadCutting, signal) : undefined;
      if (cutting) {
        for (const index of await cutting.cutFonts(doc, indexes, gone)) still.add(index);
        signal?.throwIfAborted();
        await cutting.renameAll(doc, indexes);
        signal?.throwIfAborted();
      }
      const scans = cutting?.scansIn(doc);
      const last = result.context.largestObjectNumber;
      const went: Went[] = [];
      const copies = copier.copy(doc, indexes, pictured, (where) => went.push(where));
      for (const where of went) await structure.take(where);
      signal?.throwIfAborted();
      if (cutting && scans) await cutting.rewriteScans(result, cutting.partedScans(result, scans, last), signal);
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
      const paper = paperFor(source);
      page = result.addPage(pageFor(result, paper));
      const scale = Math.min(paper.width / source.width, paper.height / source.height);
      const left = (paper.width - source.width * scale) / 2;
      const top = (paper.height + source.height * scale) / 2;
      for (const { bytes, x, y, width, height } of source.parts) {
        const image = await result.embedJpg(bytes);
        page.drawImage(image, { x: left + x * scale, y: top - (y + height) * scale, width: width * scale, height: height * scale });
      }
    }
    page!.setRotation(degrees((page!.getRotation().angle + choice.turn) % 360));
  }

  copier.finish();
  await structure.finish();
  const stopped = pages.filter((page) => copier.stopped.has(ready.get(page)!));
  if (stopped.length > 0) onStopped?.(stopped);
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
