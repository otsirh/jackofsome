import { hasUnsavedWork, type History } from '@jackofsome/kit';

export type Turn = 0 | 90 | 180 | 270;

/** Names the file that could not be used, so the user knows which one to leave out. */
export class SourceError extends Error {
  constructor(readonly source: string, options: ErrorOptions) {
    super(`Cannot read source ${source}`, options);
  }
}

/**
 * Some of the pages carry a part of a page that is not among them, if only its letters in a font, and it cannot be taken
 * out of them. The file is here all the same, for whoever wants it as it is.
 */
export class StillThereError extends Error {
  constructor(readonly pages: Page[], readonly bytes: Uint8Array) {
    super(`A part of another page is still in ${pages.length} of the pages`);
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

/** What a new file is made of. With something else it is another one. */
export interface Contents {
  pages: Page[];
  /** The PDFs whose attached files go into it. */
  withAttached: ReadonlySet<string>;
}

/** Whether the same file comes of both. A page that was turned once around, or moved there and back, is where it was. */
export function sameContents(one: Contents, other: Contents): boolean {
  return one.pages.length === other.pages.length && one.withAttached.size === other.withAttached.size
    && one.pages.every(({ id, turn }, index) => id === other.pages[index]!.id && turn === other.pages[index]!.turn)
    && [...one.withAttached].every((source) => other.withAttached.has(source));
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
 * Whether leaving would lose pages that are not in the last file, made when the history was at `saved`. An empty list is
 * nothing to lose by itself, and neither are the pages that the work started from: their files are still where they were.
 */
export function hasUnsaved(now: History<Page[]>, saved: History<Page[]>): boolean {
  const opened = now.past[0] ?? now.present;
  return hasUnsavedWork(now, saved, (pages) => pages.length === 0 || pages === opened);
}
