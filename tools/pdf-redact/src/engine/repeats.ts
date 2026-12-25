import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { around, clipTo, covers, moveWithin, overlap, type Cover, type Rect } from '../boxes.ts';
import { squeeze } from './check.ts';
import { notesOf } from './hidden.ts';
import { lettersOf } from './letters.ts';

/**
 * Boxes for every place where a page says one of these texts and none of `boxes` hides it. The page is
 * read and compared the way the check does it, so what the check has found on it is found here too.
 */
export async function repeatsOf(page: PDFPageProxy, texts: string[], boxes: Rect[]): Promise<Cover[]> {
  const size = page.getViewport({ scale: 1 });
  const notes = (await notesOf(page)).map(({ texts: lines, rect: { x, y, width, height } }) => ({
    text: `${lines.join('\n')}\n`,
    // With what is drawn around a field. A note that the page does not show gets a small box all the same:
    // it goes away with the rest of the page, once that is a picture.
    rect: clipTo(moveWithin({ x: x - 2, y: y - 2, width: width + 4, height: height + 4 }, 0, 0, size), size),
  }));
  const pieces = [...await lettersOf(page), ...notes];
  const said = squeeze(pieces.map(({ text }) => text).join(''));
  /** Which piece each character of it belongs to. */
  const from = pieces.flatMap(({ text }, index) => squeeze(text).split('').map(() => index));

  const found: Cover[] = [];
  const isCovered = ({ rect }: { rect: Rect }) => boxes.some((box) => covers(box, rect)) || found.some((box) => covers(box, rect));
  // The longest first: a number inside a line that is covered needs no box of its own.
  for (const { key, text } of texts.map((text) => ({ key: squeeze(text), text })).sort((a, b) => b.key.length - a.key.length)) {
    for (let at = said.indexOf(key); at >= 0; at = said.indexOf(key, at + key.length)) {
      const own = pieces.slice(from[at], from[at + key.length - 1]! + 1);
      if (!own.every(isCovered)) found.push(...joined(own.map(({ rect }) => rect)).map((rect) => ({ ...rect, says: text })));
    }
  }
  return found;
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
