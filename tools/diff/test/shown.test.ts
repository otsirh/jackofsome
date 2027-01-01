import { expect, test } from 'vitest';
import { compare } from '../src/compare.ts';
import { layOut, stillWanted, wantedAtFirst, withMore, type Hidden, type Wanted } from '../src/shown.ts';

const exact = { ignoreCase: false, ignoreSpaces: false };
const lines = (count: number, name = 'line') => Array.from({ length: count }, (_, index) => `${name} ${index + 1}`);
function compared(older: string[], newer: string[], options = exact) {
  const [left, right] = [older.join('\n'), newer.join('\n')];
  return { left, right, rows: compare(left, right, options)!.rows };
}

/** The table in short: how many rows stand one after the other, and what stands where some are hidden. */
const show = (wanted: Wanted, isPrinted = false): (number | string)[] =>
  layOut(wanted, isPrinted).reduce<(number | string)[]>((all, row) => {
    const before = all.at(-1);
    if ('rows' in row) return [...all, `${row.kind} ${row.rows.length}`];
    return typeof before === 'number' ? [...all.slice(0, -1), before + 1] : [...all, 1];
  }, []);

const hiddenIn = (wanted: Wanted) => layOut(wanted).filter((row): row is Hidden => 'rows' in row);
/** Presses the button in one of the places where rows are hidden. */
const press = (wanted: Wanted, place: number) => withMore(wanted, hiddenIn(wanted).at(place)!);

test('a thousand rows are on the page at first, however many small changes there are, and it says how many more', () => {
  const older = lines(30_000);
  let wanted = wantedAtFirst(compared(older, older.map((line, index) => (index % 6 === 0 ? `${line}!` : line))));
  expect(show(wanted)).toEqual([1000, 'rest 29000']);
  wanted = press(wanted, 0);
  expect(show(wanted)).toEqual([2000, 'rest 28000']);
  while (show(wanted).length > 1) wanted = press(wanted, 0);
  expect(show(wanted)).toEqual([30_000]);
});

test('what is folded takes no room, and what somebody unfolds pushes nothing off the page', () => {
  const older = lines(200);
  let wanted = wantedAtFirst(compared(older, [...older.with(99, 'line 100!'), ...lines(1500, 'new')]));
  // Three lines before a change and after it stay in sight.
  expect(show(wanted)).toEqual(['folded 96', 7, 'folded 94', 993, 'rest 510']);
  wanted = press(wanted, 0);
  expect(show(wanted)).toEqual([103, 'folded 94', 993, 'rest 510']);
  expect(show(press(wanted, 0))).toEqual([1190, 'rest 510']);
  expect(show(press(wanted, -1))).toEqual([103, 'folded 94', 1503]);
});

test('a thousand lines are unfolded at a time', () => {
  const older = lines(2600);
  let wanted = wantedAtFirst(compared(older, older.with(-1, 'line 2600!')));
  expect(show(wanted)).toEqual(['folded 2596', 4]);
  wanted = press(wanted, 0);
  expect(show(wanted)).toEqual([1000, 'folded 1596', 4]);
  expect(show(press(press(wanted, 0), 0))).toEqual([2600]);
});

test('paper takes ten thousand rows, or all that the screen shows', () => {
  const older = lines(30_000);
  let wanted = wantedAtFirst(compared(older, older.map((line, index) => (index % 6 === 0 ? `${line}!` : line))));
  expect(show(wanted, true)).toEqual([10_000, 'rest 20000']);
  for (let time = 0; time < 11; time++) wanted = press(wanted, 0);
  expect(show(wanted, true)).toEqual([12_000, 'rest 18000']);
});

test('what is folded stays folded on paper, unless somebody has begun to unfold it', () => {
  const older = lines(20_000);
  const wanted = wantedAtFirst(compared(older, older.with(4999, 'line 5000!')));
  expect(show(wanted, true)).toEqual(['folded 4996', 7, 'folded 14997']);
  expect(show(press(wanted, 0), true)).toEqual([5003, 'folded 14997']);
  // Not more of them than there is room for: ten thousand rows beside the thousand that the screen shows.
  expect(show(press(wanted, 1), true)).toEqual(['folded 4996', 11_000, 'folded 4004']);
});

test('no row is left out in silence, whatever somebody unfolds', () => {
  let seed = 1;
  const chance = (below: number) => (seed = (seed * 48_271) % 2_147_483_647) % below;
  for (let time = 0; time < 200; time++) {
    const older = lines(1 + chance(4000));
    const often = 2 + chance(300);
    const newer = older.flatMap((line) => (chance(often) > 0 ? line : [[], `${line}!`, [line, 'new']][chance(3)]!));
    let wanted = wantedAtFirst(compared(older, newer));
    for (;;) {
      for (const isPrinted of [false, true]) {
        const all = layOut(wanted, isPrinted).flatMap((row) => ('rows' in row ? row.rows : row));
        expect(all.length === wanted.of.rows.length && all.every((row, index) => row === wanted.of.rows[index])).toBe(true);
      }
      const hidden = hiddenIn(wanted).length;
      if (hidden === 0 || chance(6) === 0) break;
      wanted = press(wanted, chance(hidden));
    }
  }
});

test('what somebody has unfolded stays where it is while they go on typing', () => {
  const older = lines(200);
  const newer = older.with(99, 'line 100!');
  let wanted = press(wantedAtFirst(compared(older, newer)), 0);
  const change = (one: string[], other: string[], options = exact) => show((wanted = stillWanted(wanted, compared(one, other, options))));
  expect(show(wanted)).toEqual([103, 'folded 97']);
  // One of them changes, and a line comes above them, first in one text and then in the other.
  expect(change(older, newer.with(49, 'line 50!'))).toEqual([103, 'folded 97']);
  expect(change(older, ['new', ...newer])).toEqual([104, 'folded 97']);
  expect(change(['new', ...older], ['new', ...newer])).toEqual([104, 'folded 97']);
  expect(change(['new', ...older], newer)).toEqual([104, 'folded 97']);
  // "Swap", and another way to compare.
  expect(change(newer, ['new', ...older])).toEqual([104, 'folded 97']);
  expect(change(newer, ['new', ...older], { ignoreCase: true, ignoreSpaces: true })).toEqual([104, 'folded 97']);
  // Without the change below them they stand alone, and with it they are what they were.
  expect(change(older, ['new', ...older])).toEqual([97, 'folded 104']);
  expect(change(older, newer)).toEqual([103, 'folded 97']);
});

test('what somebody has brought onto the page stays there, too, but not with two other texts', () => {
  const older = lines(5000);
  const newer = older.map((line, index) => (index % 6 === 0 ? `${line}!` : line));
  const wanted = press(wantedAtFirst(compared(older, newer)), 0);
  expect(show(wanted)).toEqual([2000, 'rest 3000']);
  expect(show(stillWanted(wanted, compared(older, ['new', ...newer])))).toEqual([2000, 'rest 3001']);
  expect(show(stillWanted(wanted, compared(['new', ...older], ['new', ...newer])))).toEqual([1000, 'rest 4001']);
});
