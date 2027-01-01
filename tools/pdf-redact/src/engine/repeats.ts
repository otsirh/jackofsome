import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { around, covers, overlap, type Cover, type Rect } from '../boxes.ts';
import { isUnder, shownOf, writtenOn, type Part, type Written } from './hidden.ts';
import { originsIn, placesOf, read } from './same.ts';

/** A place where a page says a text: its letters, or the field that has it in it, and the boxes that would hide them. */
export interface Repeat<B extends Cover = Cover> {
  text: string;
  letters: Part[];
  boxes: B[];
}

/**
 * Every place where a page says one of these texts. `boxes` are those that are on it already, and `here` has the texts that
 * the check has found on it all the same.
 *
 * With these boxes, the page is read and compared the way the check does it, and then again with those over what was found,
 * until there is nothing left to find. So whatever the check has found is found here too, and also what is a word or a
 * number of its own only since the text beside it is covered.
 */
export async function repeatsOn(page: PDFPageProxy, texts: string[], boxes: Rect[] = [], here = texts): Promise<Repeat[]> {
  const written = await writtenOn(page);
  const readings = [written, ...(written.columns ? [written.columns] : [])];
  // The longest first: a number inside a line that is covered needs no box of its own.
  const longest = [...texts].sort((a, b) => read(b).squeezed.length - read(a).squeezed.length);
  const placesIn = ({ parts, said, from }: Written): Repeat[] =>
    longest.flatMap((text) => placesOf(said, text).map(([first, end]) => {
      const letters = parts.slice(from[first], from[end - 1]! + 1);
      // A broken file can have a letter nowhere at all, and no box would hide it.
      const rects = joined(letters.map(({ room }) => room)).filter(({ x, y, width, height }) => Number.isFinite(x + y + width + height));
      return { text, letters, boxes: rects.map((rect) => ({ ...rect, says: text })) };
    }));

  // Of a number that is covered in part, the rest may have been left to be seen.
  const isMeant = (repeat: Repeat) => here.includes(repeat.text) || uncovered([repeat], boxes).length === 0;
  const repeats = readings.flatMap(placesIn).filter(isMeant);
  for (let last: string | undefined; ;) {
    const covered = [...boxes, ...uncovered(repeats, boxes)];
    const shown = readings.map((reading) => shownOf(reading, covered));
    const all = shown.map((pieces) => pieces.join('')).join('\n');
    if (all === last) return repeats;
    last = all;
    repeats.push(...shown.flatMap((pieces, index) => placesIn({ parts: readings[index]!.parts, said: read(pieces.join('')), from: originsIn(pieces) })));
  }
}

/** Boxes for those of the places on a page that `boxes` do not hide. */
export function uncovered<B extends Cover>(repeats: Repeat<B>[], boxes: Rect[]): B[] {
  const added: B[] = [];
  const all: Rect[] = [...boxes];
  // A line across a field goes over the middle of it, and still hides nothing.
  const isCovered = (part: Part) => all.some((box) => covers(box, part.room)) && (!part.isNote || !part.isShown || isUnder(part, all));
  for (const { letters, boxes: own } of repeats) {
    if (letters.every(isCovered)) continue;
    added.push(...own);
    all.push(...own);
  }
  return added;
}

/**
 * One box for a stretch of a line, instead of one for every letter. Around the whole of a slanted line
 * it would hide half the page, so there it goes on only while it is about as high as the letters.
 */
export function joined(rects: Rect[]): Rect[] {
  const boxes: Rect[] = [];
  for (const rect of rects) {
    const last = boxes.at(-1);
    if (last) {
      const [gap, both] = [overlap(last, rect), around(last, rect)];
      const near = gap.width > -rect.height && gap.height > -rect.height;
      const inLine = both.height <= rect.height * 1.2 || both.width <= rect.width * 1.2;
      if (near && inLine) {
        boxes[boxes.length - 1] = both;
        continue;
      }
    }
    boxes.push(rect);
  }
  return boxes;
}
