import { fold, type Row, type Section } from './compare.ts';

/** Rows added to the page at a time, so huge differences do not freeze it. */
const PAGE = 1000;

/** The most rows that go on paper, apart from what the screen shows: some hundreds of sheets. With many more, a browser would seem to hang. */
const MOST = 10_000;

/** The rows that two texts make. */
export interface Compared {
  left: string;
  right: string;
  rows: Row[];
}

/** What somebody wants to see of them. */
export interface Wanted {
  of: Compared;
  /** So many rows from its beginning. What was folded does not count, or unfolding something would push out what is below it. */
  most: number;
  /** The rows that they have unfolded. */
  unfolded: ReadonlySet<Row>;
}

/** Rows that are not on the page: unchanged ones, or all that come after the last one there is room for. */
export interface Hidden {
  kind: 'folded' | 'rest';
  rows: Row[];
}

export const wantedAtFirst = (of: Compared): Wanted => ({ of, most: PAGE, unfolded: new Set() });

/** What they want to see after they have asked for more in one place. */
export const withMore = (wanted: Wanted, { kind, rows }: Hidden): Wanted =>
  kind === 'rest' ? { ...wanted, most: wanted.most + PAGE } : { ...wanted, unfolded: new Set([...wanted.unfolded, ...rows.slice(0, PAGE)]) };

/**
 * What they still want to see when the rows are others. Whoever types changes one of the texts, and a new line there moves the
 * numbers of all below it. In the other text every line keeps its number, so the rows are found again by that, after "Swap" on the
 * other side. With two other texts it begins anew.
 */
export function stillWanted(before: Wanted, now: Compared): Wanted {
  const sides = ['left', 'right'] as const;
  for (const was of sides) {
    for (const is of sides) {
      if (before.of[was] !== now[is]) continue;
      const numbers = new Set(Array.from(before.unfolded, (row) => row[was]?.number));
      return { ...before, of: now, unfolded: new Set(now.rows.filter((row) => row[is] && numbers.has(row[is].number))) };
    }
  }
  return wantedAtFirst(now);
}

/**
 * What stands in the table from its top to its end: the rows that are on the page, and in their places those that are not, so that
 * none is left out in silence.
 */
export function layOut({ of: { rows: all }, most, unfolded }: Wanted, isPrinted = false): (Row | Hidden)[] {
  const shown: (Row | Hidden)[] = [];
  let room = isPrinted ? Math.max(most, MOST) : most;
  let place = 0;
  let before: Section | undefined;
  for (const section of fold(all, unfolded)) {
    const { kind, rows } = section;
    if (kind === 'folded') {
      // Whoever has begun to unfold them gets the others on paper, too.
      const open = isPrinted && before?.kind === 'unfolded' ? room : 0;
      for (const row of rows.slice(0, open)) shown.push(row);
      if (rows.length > open) shown.push({ kind, rows: rows.slice(open) });
    } else {
      for (const [index, row] of rows.entries()) {
        if (kind === 'rows' && room-- === 0) return [...shown, { kind: 'rest', rows: all.slice(place + index) }];
        shown.push(row);
      }
    }
    place += rows.length;
    before = section;
  }
  return shown;
}
