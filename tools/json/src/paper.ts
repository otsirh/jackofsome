import type { JsonNode } from './parse.ts';

/** The most rows of a tree that go on paper, apart from what the screen shows: some hundreds of sheets. With many more, a browser would seem to hang. */
export const MOST = 10_000;

/** The most characters of the formatted text, and of the one on one line, that go on paper: some hundreds of sheets as well. */
export const MOST_TEXT = 500_000;

export const isOpenAtFirst = (depth: number) => depth < 2;

/** What is open and what is closed on the page. Paper has to know it, also of the parts that are not drawn yet. */
const states = new WeakMap<JsonNode, boolean>();
export const noteOpen = (node: JsonNode, open: boolean) => void states.set(node, open);

const childAt = (node: JsonNode, index: number) =>
  node.kind === 'object' ? node.entries[index]?.value : node.kind === 'array' ? node.items[index] : undefined;

/**
 * Shares the rows that a value may take out among its children, from the first on, until none are left. Each gets as many as it
 * needs for itself and for all that is open in it. One row is for the value itself.
 */
export function shareOut(node: JsonNode, depth: number, room: number): number[] {
  const shares: number[] = [];
  if (!(states.get(node) ?? isOpenAtFirst(depth))) return shares;
  for (let left = room - 1; left > 0; left -= shares.at(-1)!) {
    const child = childAt(node, shares.length);
    if (!child) break;
    shares.push(shareOut(child, depth + 1, left).reduce((rows, share) => rows + share, 1));
  }
  return shares;
}
