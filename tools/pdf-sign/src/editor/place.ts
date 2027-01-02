import { fitBlock, roomFor, type MeasureLine, type TextBlock } from '@jackofsome/kit';
import { plainText } from '../engine/characters.ts';
import { startsRight } from '../engine/scripts.ts';
import { SMALLEST } from '../engine/text.ts';
import type { ImageItem, Item, Rect, TextItem } from '../engine/types.ts';
import type { Work } from './entry.ts';

/*
 * An item is always whole on its page. It can touch the edge of the sheet, which a signature sometimes has
 * to, but not go past it: the file ends there, so part of a name or of a signature would be missing from it,
 * and nobody would have been told. The rule is the same for every kind of item and every way to move one or
 * to make it larger. Only a text that is too long even in small letters is not whole, and then the person is told.
 *
 * Paper has less room than that. So what the tool decides, which is where the lines of a text end and where one goes that
 * has no room, keeps clear of the edge. A person can take it there.
 *
 * A text begins where the person has clicked. One in Arabic or Hebrew goes on to the left from there, and is for the left
 * side of the page what any other is for the right one. So does a number on a line of a form in one of these languages. So
 * all that is worked out here is about its start: how far that is from the edge at its back.
 */

export type Size = Pick<Rect, 'width' | 'height'>;

/** `linesOnPage` with the fonts there are. */
export type InLines = (item: TextItem, page: Size) => TextBlock;

/** Of the letters of a text, and of the sides of a mark. */
const LARGEST = 96;
/** The longer side of a signature. Smaller than this, there would be nothing to take hold of. */
const SMALLEST_IMAGE = 16;

/** Most printers leave four millimeters of a sheet white along its edges. A small page, such as a label, has no room to lose so much. */
const marginOf = ({ width, height }: Size) => Math.min(12, width / 20, height / 20);
/** How wide the lines of a text can be that starts so far from the edge at its back. */
const roomOf = (start: number, page: Size) => ({ toEdge: page.width - marginOf(page) - start, width: page.width - 2 * marginOf(page) });

const isFromRight = ({ text, isOnLineFromRight = false }: TextItem) => startsRight(text) || (isOnLineFromRight && !/\p{L}/u.test(text));
/** Whether a text goes on to the left from where it begins. */
export const growsLeft = (item: TextItem): boolean => item.right !== undefined && isFromRight(item);
const startOf = (item: TextItem, page: Size): number => (growsLeft(item) ? page.width - item.right! : item.x);

/** Breaks a text into the lines that it has on a page. If it is too high for that, its letters get smaller, a point at a time. */
export function linesOnPage({ text, size, room = Infinity }: TextItem, page: Size, measure: MeasureLine): TextBlock {
  const sizes = [size];
  while (sizes.at(-1)! > SMALLEST) sizes.push(Math.max(SMALLEST, Math.ceil(sizes.at(-1)!) - 1));
  const margin = marginOf(page);
  return fitBlock(plainText(text), sizes, { width: Math.min(room, page.width - 2 * margin), height: page.height - 2 * margin }, measure);
}

/** The room an item takes, in the file as well as on the screen. */
export function sizeOf(item: Item, page: Size, inLines: InLines): Size {
  if (item.kind === 'image') return { width: item.width, height: item.height };
  if (item.kind === 'mark') return { width: item.size, height: item.size };
  return inLines(item, page);
}

/**
 * The item where it was asked to be, or as near to that as the page allows. One that is larger than the page
 * is made smaller, a text only if it is too high: at the edge its lines go on in the next one.
 */
export function keepOnPage<T extends Item>(item: T, page: Size, inLines: InLines): T {
  const { width, height } = sizeOf(item, page, inLines);
  if (item.kind === 'text') {
    const margin = item.margin ?? marginOf(page);
    const start = clamp(startOf(item, page), 0, page.width - margin - width);
    const across = growsLeft(item) ? { x: page.width - start - width, right: page.width - start } : { x: start };
    return { ...item, size: inLines(item, page).size, ...across, y: clamp(item.y, 0, page.height - margin - height) };
  }
  const fit = Math.min(1, page.width / width, page.height / height);
  return {
    ...item,
    ...(item.kind === 'image' ? { width: width * fit, height: height * fit } : { size: item.size * fit }),
    x: clamp(item.x, 0, page.width - width * fit),
    y: clamp(item.y, 0, page.height - height * fit),
  };
}

/**
 * An item that a person has moved, so that its left side is at `x`. All of it stays in sight. A text can be as near to the
 * edge of the sheet then as it was taken, and begins where it does by now, also if it is read the other way round some day.
 */
export function moved<T extends Item>(item: T, page: Size, inLines: InLines): T {
  if (item.kind !== 'text') return item;
  const { width, height } = sizeOf(item, page, inLines);
  const fromRight = isFromRight(item);
  const start = fromRight ? item.x + width : item.x;
  const begun = { ...item, x: start, right: start };
  const { x, y } = keepOnPage({ ...begun, margin: 0 }, page, inLines);
  const margin = Math.max(0, Math.min(fromRight ? x : page.width - x - width, page.height - y - height));
  return { ...begun, margin: margin < marginOf(page) - 0.001 ? margin : undefined };
}

/**
 * A text with the room that its lines have: up to the edge of the page from where it is now. One that has come to the
 * edge already keeps the room that it has, so moving it does not break its lines anew.
 */
export function withRoom(item: TextItem, page: Size, inLines: InLines): TextItem {
  return isBroken(item, page, inLines) ? item : { ...item, room: roomAt(item, item.size, page, inLines) };
}

const isBroken = (item: TextItem, page: Size, inLines: InLines) => inLines(item, page).next < Infinity;
const roomAt = (item: TextItem, size: number, page: Size, inLines: InLines) =>
  roomFor(roomOf(startOf(keepOnPage(item, page, inLines), page), page), size);

/**
 * A text after something was typed in it. Its first letter can turn it round. Then it goes on to the other side from where
 * it was begun, and has the room that there is on that side.
 */
export function withText(item: TextItem, text: string, page: Size): TextItem {
  const next = { ...item, text };
  return growsLeft(next) === growsLeft(item) ? next : { ...next, room: roomFor(roomOf(startOf(next, page), page), next.size) };
}

/** After a press of "Smaller" or "Larger". Where "Larger" ends is for the page to say. */
export function resized<T extends Item>(item: T, larger: boolean, page: Size, inLines: InLines): T {
  const placed = keepOnPage(item, page, inLines);
  if (placed.kind === 'image') return { ...placed, ...withWidth(placed, placed.width * (larger ? 1.15 : 1 / 1.15)) };
  const size = clamp(Math.round(placed.size + (larger ? 1 : -1)), Math.min(SMALLEST, placed.size), LARGEST);
  if (item.kind !== 'text') return { ...placed, size };
  const room = isBroken(item, page, inLines)
    ? roomFor(roomOf(startOf(item, page), page), size, { room: Math.min(item.room ?? Infinity, roomOf(0, page).width), size: placed.size })
    : roomAt(item, size, page, inLines);
  // It stays where it was asked to be, so in its old size it is again where it was.
  return { ...item, size, room };
}

/** With the bottom right corner dragged this far to the right. The corner opposite to it stays where it is. */
export function dragCorner(item: ImageItem, by: number, page: Size): ImageItem {
  const room = Math.min(page.width - item.x, ((page.height - item.y) * item.width) / item.height);
  return { ...item, ...withWidth(item, Math.min(room, item.width + by)) };
}

/** An image in this width. One that is already below the smallest size, in a small field for one, does not grow to it. */
function withWidth({ width, height }: ImageItem, wanted: number): Size {
  const factor = Math.max(wanted / width, Math.min(1, SMALLEST_IMAGE / Math.max(width, height)));
  return { width: width * factor, height: height * factor };
}

/**
 * Whether nothing about an item has changed. What is worked out anew can differ in the last digits. How much room a text
 * has for more cannot be seen, and neither where it would begin if it was read the other way round.
 */
export function same(a: Item, b: Item): boolean {
  const other: Record<string, unknown> = { ...b };
  const unseen = a.kind === 'text' ? ['room', growsLeft(a) ? 'x' : 'right'] : [];
  return Object.entries(a).every(([key, value]) =>
    unseen.includes(key) || (typeof value === 'number' ? Math.abs(value - Number(other[key])) < 0.001 : value === other[key]));
}

/**
 * Whether the same comes of both in the file. A text that is still being typed is another object at every letter, and comes
 * last until it is done. One without letters is not in the file at all.
 */
export function sameWork(one: Work, other: Work): boolean {
  const inFile = ({ items }: Work) => items.filter((item) => item.kind !== 'text' || item.text);
  const [items, others] = [inFile(one), inFile(other)];
  return one.changes === other.changes && items.length === others.length && items.every((item) => others.some((twin) => same(item, twin)));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
