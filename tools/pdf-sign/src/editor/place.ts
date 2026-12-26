import { fitBlock, roomFor, type MeasureLine, type TextBlock } from '@jackofsome/kit';
import { plainText } from '../engine/characters.ts';
import { SMALLEST } from '../engine/text.ts';
import type { ImageItem, Item, Rect, TextItem } from '../engine/types.ts';
import type { Work } from './entry.ts';

/*
 * An item is always whole on its page. It can touch the edge of the sheet, which a signature sometimes has
 * to, but not go past it: the file ends there, so part of a name or of a signature would be missing from it,
 * and nobody would have been told. The rule is the same for every kind of item and every way to move one or
 * to make it larger. Only a text that is too long even in small letters is not whole, and then the person is told.
 */

export type Size = Pick<Rect, 'width' | 'height'>;

/** `linesOnPage` with the fonts there are. */
export type InLines = (item: TextItem, page: Size) => TextBlock;

/** Of the letters of a text, and of the sides of a mark. */
const LARGEST = 96;
/** The longer side of a signature. Smaller than this, there would be nothing to take hold of. */
const SMALLEST_IMAGE = 16;

/** Breaks a text into the lines that it has on a page. If it is too high for that, its letters get smaller, a point at a time. */
export function linesOnPage({ text, size, room = Infinity }: TextItem, page: Size, measure: MeasureLine): TextBlock {
  const sizes = [size];
  while (sizes.at(-1)! > SMALLEST) sizes.push(Math.max(SMALLEST, Math.ceil(sizes.at(-1)!) - 1));
  return fitBlock(plainText(text), sizes, { width: Math.min(room, page.width), height: page.height }, measure);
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
  const placed = (width: number, height: number) => ({ x: clamp(item.x, 0, page.width - width), y: clamp(item.y, 0, page.height - height) });
  if (item.kind === 'text') return { ...item, size: inLines(item, page).size, ...placed(width, height) };
  const fit = Math.min(1, page.width / width, page.height / height);
  return {
    ...item,
    ...(item.kind === 'image' ? { width: width * fit, height: height * fit } : { size: item.size * fit }),
    ...placed(width * fit, height * fit),
  };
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
  roomFor({ toEdge: page.width - keepOnPage(item, page, inLines).x, width: page.width }, size);

/** After a press of "Smaller" or "Larger". Where "Larger" ends is for the page to say. */
export function resized<T extends Item>(item: T, larger: boolean, page: Size, inLines: InLines): T {
  const placed = keepOnPage(item, page, inLines);
  if (placed.kind === 'image') return { ...placed, ...withWidth(placed, placed.width * (larger ? 1.15 : 1 / 1.15)) };
  const size = clamp(Math.round(placed.size + (larger ? 1 : -1)), Math.min(SMALLEST, placed.size), LARGEST);
  if (item.kind !== 'text') return { ...placed, size };
  const room = isBroken(item, page, inLines)
    ? roomFor({ toEdge: page.width - item.x, width: page.width }, size, { room: Math.min(item.room ?? Infinity, page.width), size: placed.size })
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
 * has for more cannot be seen.
 */
export function same(a: Item, b: Item): boolean {
  const other: Record<string, unknown> = { ...b };
  return Object.entries(a).every(([key, value]) =>
    key === 'room' || (typeof value === 'number' ? Math.abs(value - Number(other[key])) < 0.001 : value === other[key]));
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
