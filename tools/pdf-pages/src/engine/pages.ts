import type { History } from '@jackofsome/kit';

export type Turn = 0 | 90 | 180 | 270;

/** Names the file that could not be used, so the user knows which one to leave out. */
export class SourceError extends Error {
  constructor(readonly source: string, options: ErrorOptions) {
    super(`Cannot read source ${source}`, options);
  }
}

/** One page of the result: which page of which file, and how far the user turned it. */
export interface Page {
  id: string;
  source: string;
  /** Zero-based position in its file. */
  index: number;
  /** Clockwise, on top of the page's own rotation. */
  turn: Turn;
}

/** Moves the chosen pages, in their current order, in front of what is now at `before`. */
export function movePages(pages: Page[], ids: ReadonlySet<string>, before: number): Page[] {
  const chosen = pages.filter((page) => ids.has(page.id));
  const rest = (part: Page[]) => part.filter((page) => !ids.has(page.id));
  const moved = [...rest(pages.slice(0, before)), ...chosen, ...rest(pages.slice(before))];
  return moved.every((page, index) => page === pages[index]) ? pages : moved;
}

export function turnPages(pages: Page[], ids: ReadonlySet<string>): Page[] {
  return pages.map((page) => (ids.has(page.id) ? { ...page, turn: ((page.turn + 90) % 360) as Turn } : page));
}

/**
 * Whether leaving would lose pages that are not in the last file, made when the history was at `saved`: the ones
 * on the screen, or the ones that redo has come to lead to since. An empty list is nothing to lose by itself, but
 * undo still brings back what was there before it.
 */
export function hasUnsaved(now: History<Page[]>, saved: History<Page[]>): boolean {
  const shown = ({ past, present }: History<Page[]>) => [...past, present].findLast((pages) => pages.length > 0);
  return shown(now) !== shown(saved) || now.future.some((pages) => pages.length > 0 && !saved.future.includes(pages));
}
