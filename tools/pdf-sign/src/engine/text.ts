import type { TextWidget } from './types.ts';

/**
 * The screen and the exported PDF must put text in the same place, so both use
 * these numbers. They are Arimo's own metrics; a test checks them against the font.
 */
export const ASCENT = 0.905;
export const DESCENT = 0.212;
export const LINE_HEIGHT = 1.2;
/** Distance from the top of a line box to the baseline, in ems. */
export const BASELINE = (LINE_HEIGHT - (ASCENT + DESCENT)) / 2 + ASCENT;

export const MARK_PATHS = {
  check: 'M4 13 L10 19 L20 5',
  cross: 'M5 5 L19 19 M19 5 L5 19',
} as const;
/** Marks are drawn on a 24-unit grid. */
export const MARK_GRID = 24;
export const MARK_STROKE = 2.6;

/**
 * Whether a text has a cell for each character. A limit can be absurd, and cells less than a point
 * wide are none to write in: such a field is one like any other.
 */
export const isComb = (asked: boolean, limit: number, width: number): boolean => asked && limit > 0 && limit <= width;

/** The size a field gives for its letters. Zero if it leaves that open, or if nothing written in it could be read. */
export const askedSize = (size: number, height: number): number => (size >= 1 && size <= 2 * height ? size : 0);

export function fieldFontSize({ fontSize, multiline, rect }: Pick<TextWidget, 'fontSize' | 'multiline'> & { rect: { height: number } }): number {
  return askedSize(fontSize, rect.height) || (multiline ? 11 : Math.min(12, Math.max(4, rect.height * 0.65)));
}
