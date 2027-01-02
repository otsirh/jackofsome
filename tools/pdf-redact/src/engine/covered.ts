import { covers, innerOf, type Cover, type Rect } from '../boxes.ts';
import { isUnder, linesOf, spanOf, textIn, textsOf, type Line, type Part, type Written } from './hidden.ts';
import { lettersIn, placesOf, UNREAD, wholeWithin } from './same.ts';

/** A text that somebody has covered, and the letters of it that nothing may be seen of. */
export interface Covered {
  text: string;
  parts: Part[];
}

/**
 * What the boxes were meant to hide, a line at a time. For the search in the finished file a letter is covered as soon as its
 * middle is. But a line that is drawn through a number, or a box that is a little too low, leaves enough of each letter to be
 * read. Whether something of them can still be seen only the page can tell (`ink.ts`), and these are the letters to ask about.
 *
 * The boxes that the tool has put over a text by itself are to go over all of it. But they are made by what the font says of
 * its letters, and not every font says the truth. So the page is asked about these letters as well.
 */
export function coveredBy(written: Written, boxes: Cover[]): Covered[] {
  const byHand = boxes.filter(({ says }) => says === undefined);
  const all = new Set(written.parts.filter((part) => isUnder(part, byHand)));
  const under = byHand.map((box) => ({ box, parts: [...all].filter((part) => isUnder(part, [box])) }));
  const meant = new Set(under.flatMap(({ parts }) => meantBy(parts)));
  const covered = linesOf(written, (part) => all.has(part)).map((line) => coveredIn(written, withoutNeighbours(written, line), (part) => meant.has(part)));
  const mayMiss = under.filter(({ parts }) => parts.filter(counts).length < 2).map(({ box }) => box);
  const missed = missedBy(written, all, mayMiss).map((line) => coveredIn(written, line));
  // A list shows more than what is chosen in it. What a box leaves of the rest was not meant to be hidden.
  const notes = [...meant].filter(({ isWhole }) => isWhole).map((note) => {
    const drawn = note.drawn!.filter((_, letter) => byHand.some((box) => covers(box, note.letters![letter]!)));
    return { text: textsOf(note).find(Boolean) ?? '', parts: [{ ...note, drawn }] };
  });
  return [...covered, ...missed, ...notes, ...coveredByTool(written, boxes)].filter(({ text, parts }) => text && parts.some(({ drawn }) => drawn?.length));
}

/** The places of a text that the tool has put boxes over. */
function coveredByTool({ parts, said, from }: Written, boxes: Cover[]): Covered[] {
  const texts = new Set(boxes.flatMap(({ says }) => says ?? []));
  return Array.from(texts).flatMap((text) => {
    const own = boxes.filter(({ says }) => says === text);
    return placesOf(said, text).map(([first, end]) => ({ text, parts: parts.slice(from[first], from[end - 1]! + 1).filter(counts) }))
      .filter(({ parts }) => parts.some(({ room }) => own.some((box) => covers(box, room))));
  });
}

const coveredIn = (written: Written, line: Line, isMeant: (part: Part) => boolean = () => true): Covered =>
  ({ text: textIn(written, line), parts: written.parts.slice(...line).filter((part) => counts(part) && isMeant(part)) });

/** Whether it is a letter or a digit, or may be one. A comma tells nothing, nor do the dots that a form has under a word. */
const counts = ({ text }: Part) => /[\p{L}\p{M}\p{N}\ufffd]/u.test(text);

/** Where a letter is. In a field, that is not where the field is. */
const placeOf = ({ rect, letters: [own = rect] = [] }: Part) => own;
const sizeOf = (part: Part) => Math.max(placeOf(part).width, placeOf(part).height);

/** So many times as large as the words on a page is what goes across it behind them, such as DRAFT. */
const HUGE = 4;

/**
 * Those of the letters under a box that it was meant for. A box over some words also goes over the middle of a huge letter
 * that they are written on. If they stand beside it or above it, as on a ticket, it was meant for both.
 */
function meantBy(under: Part[]): Part[] {
  const drawn = under.filter(({ drawn }) => drawn?.length);
  const smallest = drawn.reduce((least, part) => Math.min(least, sizeOf(part)), Infinity);
  const isBehind = (part: Part) => drawn.some((other) => sizeOf(other) * HUGE < sizeOf(part) && covers(innerOf(placeOf(part)), placeOf(other)));
  return drawn.filter((part) => sizeOf(part) <= smallest * HUGE || !isBehind(part));
}

/**
 * Over a word, a box is often a little too large, and goes over most of a letter of the next one as well, or of one on the line
 * below. The rest of that word stays on the page, so it tells nothing if something of this letter can be seen. Nor is a single
 * letter ever said to be gone. Two of them are, so nothing longer is left out here.
 */
function withoutNeighbours(written: Written, [first, last]: Line): Line {
  const { parts, said, from } = written;
  const end = parts[last - 1]!.text === LOWER ? last - 1 : last;
  const isOne = (start: number, stop: number) => isOneLetter(parts.slice(start, stop).filter(counts));
  if (isOne(first, end) && (goesOn(parts, first) || goesOn(parts, end))) return [first, first];
  const [start, stop] = wholeWithin(said, ...spanOf(written, [first, end]));
  // It is a part of one word or number.
  if (start >= stop) return [first, end];
  let [begins, ends] = [from[start]!, from[stop - 1]! + 1];
  // Not everywhere does the text tell where a word begins: in Thai or Chinese it does not. What is before the first space may be cut off as well.
  const spaces = parts.slice(first, end).flatMap(({ text }, index) => (text.trim() || text === LOWER ? [] : first + index));
  if (begins === first && goesOn(parts, first)) begins = spaces[0] ?? first;
  if (ends === end && goesOn(parts, end)) ends = spaces.at(-1) ?? end;
  const rest: Line = [isOne(first, begins) ? begins : first, isOne(ends, end) ? ends : end];
  return parts.slice(...rest).some(counts) ? rest : [first, end];
}

/** Whether these are one letter with its marks. Some fonts draw those on their own, in the same place, and do not say what they are. */
function isOneLetter(parts: Part[]): boolean {
  const [first, ...others] = parts.map(placeOf);
  const known = parts.filter(({ text }) => !text.includes(UNREAD));
  if (!first || lettersIn(known.map(({ text }) => text).join('')) > 1) return false;
  const middle = ({ x, y, width, height }: Rect) => [x + width / 2, y + height / 2] as const;
  return known.length === parts.length || others.every((other) => {
    const [[x1, y1], [x2, y2]] = [middle(first), middle(other)];
    return Math.hypot(x2 - x1, y2 - y1) < Math.max(first.width, first.height) / 4;
  });
}

/** Stands between two letters of which one is a little lower. In some writing of Arabic, every letter of a word is lower than the last. */
const LOWER = '\v';

/** Whether a word goes on from the letter before this one to it. */
function goesOn(parts: Part[], at: number): boolean {
  let [before, after] = [at - 1, at];
  while (parts[before]?.text === LOWER) before--;
  while (parts[after]?.text === LOWER) after++;
  return [parts[before], parts[after]].every((part) => part && counts(part)) && !parts[after]!.text.startsWith('\n');
}

/**
 * Lines that a box was meant for which goes over the middle of next to nothing: it covers a little less than half of a name, or
 * is drawn through it as a line that is a little too low, and there it may go over the dots under the name.
 */
function missedBy(written: Written, covered: Set<Part>, boxes: Rect[]): Line[] {
  const isMissed = (part: Part) => !covered.has(part) && boxes.some((box) => justMisses(box, placeOf(part)) || justMisses(onItsSide(box), onItsSide(placeOf(part))));
  // A box that ends beside a line goes over a part of its last letter too, and was not meant for that.
  return boxes.length === 0 ? [] : linesOf(written, isMissed).filter((line) => written.parts.slice(...line).filter(counts).length > 1);
}

/** Whether a box above or below the middle of a letter goes over a good part of it: of its upper or lower half, or through it as a line. */
function justMisses(box: Rect, { x, y, width, height }: Rect): boolean {
  const [across, down] = [x + width / 2, y + height / 2];
  if (across < box.x || across > box.x + box.width) return false;
  const isLine = box.y > y && box.y + box.height < y + height;
  return Math.max(box.y - down, down - box.y - box.height) <= height * (isLine ? 0.2 : 0.1);
}

const onItsSide = ({ x, y, width, height }: Rect): Rect => ({ x: y, y: x, width: height, height: width });
