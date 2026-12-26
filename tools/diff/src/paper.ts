import type { Section } from './compare.ts';

/** The most rows that go on paper, apart from what the screen shows: some hundreds of sheets. With many more, a browser would seem to hang. */
export const MOST = 10_000;

/** How many rows of each section there is room for on paper, if they are taken from the first on and `most` fit in all. */
export function roomOnPaper(sections: Section[], most: number): number[] {
  let left = most;
  return sections.map(({ kind, rows }) => {
    const room = Math.min(left, rows.length);
    // What is folded takes no room, unless somebody opens it, and then they want to have it.
    if (kind === 'rows') left -= room;
    return room;
  });
}
