import { plainText } from '../engine/characters.ts';
import { LINE_HEIGHT } from '../engine/text.ts';
import type { ImageItem, Item, Rect } from '../engine/types.ts';

/*
 * An item is always whole on its page. It can touch the edge of the sheet, which a signature sometimes has
 * to, but not go past it: the file ends there, so part of a name or of a signature would be missing from it,
 * and nobody would have been told. The rule is the same for every kind of item and every way to move one or
 * to make it larger.
 */

export type Size = Pick<Rect, 'width' | 'height'>;

/** How wide a line of this text is at a font size of 1. */
export type LineWidth = (line: string, text: string) => number;

/** Font sizes for text, and the sides of the marks. */
const SMALLEST = 5;
const LARGEST = 96;
/** The longer side of a signature. Smaller than this, there would be nothing to take hold of. */
const SMALLEST_IMAGE = 16;

/** The room an item takes, in the file as well as on the screen. */
export function sizeOf(item: Item, lineWidth: LineWidth): Size {
  if (item.kind === 'image') return { width: item.width, height: item.height };
  if (item.kind === 'mark') return { width: item.size, height: item.size };
  const lines = plainText(item.text).split('\n');
  const widest = lines.reduce((most, line) => Math.max(most, lineWidth(line, item.text)), 0);
  return { width: widest * item.size, height: lines.length * LINE_HEIGHT * item.size };
}

/**
 * The item where it was asked to be, or as near to that as the page allows. One that is larger than the page
 * is made smaller.
 */
export function keepOnPage<T extends Item>(item: T, page: Size, lineWidth: LineWidth): T {
  const { width, height } = sizeOf(item, lineWidth);
  const fit = Math.min(1, page.width / width, page.height / height);
  return {
    ...item,
    ...(item.kind === 'image' ? { width: width * fit, height: height * fit } : { size: item.size * fit }),
    x: clamp(item.x, 0, page.width - width * fit),
    y: clamp(item.y, 0, page.height - height * fit),
  };
}

/** After a press of "Smaller" or "Larger". Where "Larger" ends is for the page to say. */
export function resized<T extends Item>(item: T, larger: boolean): T {
  if (item.kind === 'image') return { ...item, ...withWidth(item, item.width * (larger ? 1.15 : 1 / 1.15)) };
  const size = Math.round(item.size + (larger ? 1 : -1));
  return { ...item, size: clamp(size, Math.min(SMALLEST, item.size), LARGEST) };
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

/** Whether nothing about an item has changed. What is worked out anew can differ in the last digits. */
export function same(a: Item, b: Item): boolean {
  const other: Record<string, unknown> = { ...b };
  return Object.entries(a).every(([key, value]) =>
    typeof value === 'number' ? Math.abs(value - Number(other[key])) < 0.001 : value === other[key]);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
