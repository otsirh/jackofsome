import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { around, clipTo, covers, moveWithin, overlap, type Cover, type Rect } from '../boxes.ts';
import { notesOf } from './hidden.ts';
import { lettersOf } from './letters.ts';
import { originsIn, placesOf, read } from './same.ts';

/** A place where a page says a text: its letters, or the field that has it in it, and the boxes that would hide them. */
export interface Repeat<B extends Cover = Cover> {
  text: string;
  letters: Rect[];
  boxes: B[];
}

/**
 * Every place where a page says one of these texts. The page is read and compared the way the check does it,
 * so what the check has found on it is found here too.
 */
export async function repeatsOn(page: PDFPageProxy, texts: string[]): Promise<Repeat[]> {
  const size = page.getViewport({ scale: 1 });
  const notes = (await notesOf(page)).map(({ texts: lines, rect: { x, y, width, height } }) => ({
    text: `\n${lines.join('\n')}`,
    // With what is drawn around a field. A note that the page does not show gets a small box all the same:
    // it goes away with the rest of the page, once that is a picture.
    rect: clipTo(moveWithin({ x: x - 2, y: y - 2, width: width + 4, height: height + 4 }, 0, 0, size), size),
  }));
  const pieces = [...await lettersOf(page), ...notes];
  const written = pieces.map(({ text }) => text);
  const said = read(written.join(''));
  const from = originsIn(written);

  // The longest first: a number inside a line that is covered needs no box of its own.
  const longest = [...texts].sort((a, b) => read(b).squeezed.length - read(a).squeezed.length);
  return longest.flatMap((text) => placesOf(said, text).map(([first, end]) => {
    const letters = pieces.slice(from[first], from[end - 1]! + 1).map(({ rect }) => rect);
    return { text, letters, boxes: joined(letters).map((rect) => ({ ...rect, says: text })) };
  }));
}

/** Boxes for those of the places on a page that `boxes` do not hide. */
export function uncovered<B extends Cover>(repeats: Repeat<B>[], boxes: Rect[]): B[] {
  const added: B[] = [];
  const isCovered = (letter: Rect) => boxes.some((box) => covers(box, letter)) || added.some((box) => covers(box, letter));
  for (const { letters, boxes: own } of repeats) if (!letters.every(isCovered)) added.push(...own);
  return added;
}

/**
 * One box for a stretch of a line, instead of one for every letter. Around the whole of a slanted line
 * it would hide half the page, so there it goes on only while it is about as high as the letters.
 */
function joined(rects: Rect[]): Rect[] {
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
