import type { PDFDocument } from '@cantoo/pdf-lib';
import { isReadWhole, openDocument } from '@jackofsome/pdf';
import { changedPages } from '@jackofsome/pdf/changed';
import { isWithin, type Box } from './boxes.ts';
import { check, named, sought, type Checked, type Leftover } from './engine/check.ts';
import { coveredBy } from './engine/covered.ts';
import { textOf } from './engine/hidden.ts';
import { summaryOf, type Summary } from './engine/letters.ts';
import { alsoPictures, beyondEdges, loadOriginal, redact, UnreadablePagesError, type Picture, type Told } from './engine/redact.ts';
import { repeatsOn, uncovered, type Repeat } from './engine/repeats.ts';
import { stillSeen } from './ink.ts';
import type { OpenedPdf } from './open.ts';
import { pictureOf } from './render.ts';

export { CanvasLimitError } from '@jackofsome/image';
export { UnreadablePagesError } from './engine/redact.ts';
export { UndrawnError } from './drawing.ts';

/** A text that boxes were put over, and something of it can still be seen beside them. */
export interface Exposed extends Leftover {
  /** They hide all of it. */
  boxes: Box[];
}

export interface Saved extends Checked, Told {
  bytes: Uint8Array;
  exposed: Exposed[];
  /** How many pages with boxes became pictures. */
  pictures: number;
  /** How many others had to, because what is under the boxes was in them too, out of sight. */
  alsoPictures: number;
  /** And how many more, because they would have come out otherwise than they were shown. */
  changed: number;
  /** What was under the boxes, and the finished file was searched for it. */
  searched: string[];
  /** What was under them too, but is so short that it was not. */
  tooShort: string[];
  /** What has letters in it that could not be read, so it may be there all the same. */
  unread: string[];
  /** Zero-based pages that stay as they are and have something on them that cannot be shown. Nobody knows to put a box on that. */
  unseenOn: number[];
  /** The name of the original says it too, so the new file must not be called after it. */
  named: boolean;
}

/** Which page of how many is being worked on. */
export interface PageOf {
  page: number;
  pages: number;
}

/** The page that is being drawn, and then all that is done with the file as a whole: it is put together and looked through. */
export type Progress = PageOf | 'checking';

/**
 * The new file, already checked: with a picture in place of every page that has a box, or that hides what is under one.
 * `notWhole` are the pages (zero-based) of which not everything could be shown on the screen. Whatever this waits for is
 * given up with the signal.
 */
export async function save(
  pdf: OpenedPdf, boxes: Box[], notWhole: ReadonlySet<number>, progress: (now: Progress) => void, givenUp: AbortSignal,
): Promise<Saved> {
  const byPage = groupByPage(boxes);

  progress({ page: 1, pages: byPage.size });
  const whole = { bytes: pdf.bytes, password: pdf.password, pages: pdf.refs };
  const original = await loadOriginal(whole, givenUp);
  const others = await alsoPictures(original, pdf.doc, byPage);

  const pictures = new Map<number, Picture>();
  const hidden = new Set<string>();
  const besides = new Set<string>();
  const shown = new Map<number, string>();
  const exposed = new Map<string, Exposed>();
  let told: Told = { fontTellsOn: [], stoppedOn: [] };
  /** The new file, with these pages as pictures too. The original is of no use afterwards. */
  const make = async (original: PDFDocument, pages: number[]) => {
    const beyond = await beyondEdges(original, pdf.doc, byPage, pages);
    const all = pictures.size + pages.length;
    for (const index of pages) {
      progress({ page: pictures.size + 1, pages: all });
      const own = byPage.get(index) ?? [];
      const page = await pdf.doc.getPage(index + 1);
      // The picture first. A page that cannot be drawn often cannot be read either, and only this says which page it is.
      const picture = await pictureOf(page, own, beyond.get(index)!);
      pictures.set(index, picture);
      const text = await textOf(page, own);
      text.hidden.forEach((line) => hidden.add(line));
      text.besides.forEach((word) => besides.add(word));
      shown.set(index, text.shown);
      const covered = coveredBy(text.written, own);
      for (const [at, rects] of (await stillSeen(page, picture, covered)).entries()) {
        if (!rects) continue;
        const says = covered[at]!.text;
        const { pages, boxes } = exposed.get(says) ?? { pages: [], boxes: [] };
        const over = rects.map((rect) => ({ ...rect, id: crypto.randomUUID(), page: index, says }));
        exposed.set(says, { text: says, pages: [...new Set([...pages, index])].sort((a, b) => a - b), boxes: [...boxes, ...over] });
      }
      // pdf.js keeps what it decoded for a page until it is told to let go. A page on screen stays as it is.
      page.cleanup();
    }
    progress('checking');
    return redact(original, pictures, (now) => (told = now), givenUp).catch(async (error: unknown) => {
      // The way out is a box on each of these pages. But if one cannot be drawn whole, that would be turned down too, and this says so.
      if (error instanceof UnreadablePagesError) for (const index of error.pages) await pictureOf(await pdf.doc.getPage(index + 1), [], []);
      throw error;
    });
  };
  let redacted = await make(original, [...byPage.keys(), ...others]);
  // The other pages have been seen as well, and are expected to stay as they were. If one of them has come out otherwise, a
  // picture of what was seen takes its place. If there can be none, this fails.
  let changed = 0;
  const drawn = new Map<number, Summary>();
  for (;;) {
    const otherwise = await changedPages(pdf, redacted, [...pdf.pages.keys()].filter((index) => !pictures.has(index)), givenUp, async (index, page, steps) => {
      drawn.set(index, await summaryOf(page, steps));
    });
    if (otherwise.length === 0) break;
    changed += otherwise.length;
    redacted = await make(await loadOriginal(whole, givenUp), otherwise);
  }
  // Opened the way anyone who gets the file will open it.
  const open = (file: Uint8Array) => openDocument(file, '', givenUp);
  const { doc, bytes, close } = await open(redacted);
  try {
    const texts = [...hidden, ...besides];
    const checked = await check(bytes, doc, texts, shown, open, drawn);
    const unseenOn: number[] = [];
    for (const index of pdf.pages.keys()) {
      if (pictures.has(index)) continue;
      // As it was shown, and as it came out: by now the text of every page has been read there, also of those that nobody looked at.
      const isWhole = !notWhole.has(index) && (await isReadWhole(await pdf.doc.getPage(index + 1))) && (await isReadWhole(await doc.getPage(index + 1)));
      if (!isWhole) unseenOn.push(index);
    }
    return { ...checked, exposed: [...exposed.values()], unseenOn, ...told, bytes, pictures: byPage.size, alsoPictures: others.length, changed, ...sought([...hidden]), named: named(pdf.fileName, texts) };
  } finally {
    close();
  }
}

/**
 * Boxes over what the check has found: all that there are for it, and which of them a list of boxes lacks. Finding the
 * places takes a while, and boxes come and go meanwhile, as they do later on with undo and redo.
 *
 * `made` are the boxes that the file was made with. Where a text could be read in spite of them, the check has named the
 * page. The places that were under them are looked for as well: once a box is gone, the text there can be read again.
 * `exposed` are those that hide all of what could still be seen beside the ones it was made with.
 */
export async function coverLeftovers(pdf: Pick<OpenedPdf, 'doc'>, leftovers: Leftover[], made: Box[], progress: (now: PageOf) => void, exposed: Box[] = []) {
  const madeByPage = groupByPage(made);
  const numbers = leftovers.length > 0 ? [...new Set([...leftovers.flatMap(({ pages }) => pages), ...madeByPage.keys()])] : [];
  const found = new Map<number, Repeat<Box>[]>();
  for (const [index, number] of numbers.entries()) {
    progress({ page: index + 1, pages: numbers.length });
    const page = await pdf.doc.getPage(number + 1);
    const here = leftovers.filter(({ pages }) => pages.includes(number)).map(({ text }) => text);
    const repeats = await repeatsOn(page, leftovers.map(({ text }) => text), madeByPage.get(number), here);
    found.set(number, repeats.map((repeat) => ({
      ...repeat, boxes: repeat.boxes.map((box) => ({ ...box, id: crypto.randomUUID(), page: number })),
    })));
    page.cleanup();
  }
  const missingFrom = (boxes: Box[]): Box[] => {
    const over = exposed.filter((box) => !boxes.some((other) => other.page === box.page && isWithin(box, other)));
    const byPage = groupByPage([...boxes, ...over]);
    return [...over, ...[...found].flatMap(([page, repeats]) => uncovered(repeats, byPage.get(page) ?? []))];
  };
  return { all: [...exposed, ...[...found.values()].flat().flatMap(({ boxes }) => boxes)], missingFrom };
}

function groupByPage(boxes: Box[]): Map<number, Box[]> {
  const byPage = new Map<number, Box[]>();
  for (const box of boxes) byPage.set(box.page, [...(byPage.get(box.page) ?? []), box]);
  return byPage;
}
