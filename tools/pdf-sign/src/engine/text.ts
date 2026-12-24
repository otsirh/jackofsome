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

export function fieldFontSize(widget: Pick<TextWidget, 'fontSize' | 'multiline' | 'rect'>): number {
  if (widget.fontSize > 0) return widget.fontSize;
  return widget.multiline ? 11 : Math.min(12, Math.max(4, widget.rect.height * 0.65));
}
