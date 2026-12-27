import { expect, test } from 'vitest';
import { failureFor, isDue, nextOf, NONE, readyFor, withAdded, withChange, withContents, without, type Files, type Item, type Made } from '../src/files.ts';
import type { Opened } from '../src/open.ts';

const file = (name: string, bytes = 1000) => new File(['x'.repeat(bytes)], name, { type: 'application/pdf' });
/** A file that is open, with a copy of it as a single one has. */
const opened = (original: File): Opened => ({
  file: new File([original], original.name), size: original.size, password: null, pages: 1, isRelisted: false, lacksPages: false, shown: [], cover: null,
});
/** What came of it for this limit. */
const made = (limit: number, bytes: number | null): Made => ({
  limit, blob: bytes === null ? null : new Blob(['x'.repeat(bytes)]), recoded: 1, failed: 0, broken: 0, rest: 0, leftOut: false, signed: false,
});

/** A list of files that are open. Each is called by its letter and has this many bytes. */
function open(sizes: Record<string, number>): Files {
  const files = withAdded(NONE, Object.entries(sizes).map(([name, bytes]) => file(`${name}.pdf`, bytes)));
  return files.items.reduce((all, { id, file }) => withChange(all, id, { opened: opened(file) }), files);
}
const find = ({ items }: Files, name: string) => items.find(({ file }) => file.name === `${name}.pdf`)!;
const change = (files: Files, name: string, part: Partial<Item>) => withChange(files, find(files, name).id, part);
const names = ({ items }: Files) => items.map(({ file }) => file.name);
const nameOf = (item: Item | null) => item?.file.name ?? null;

test('several files are a list, and it stays one until nothing is left in it', () => {
  const one = withAdded(NONE, [file('a.pdf')]);
  expect(one.listed).toBe(false);
  const two = withAdded(one, [file('b.pdf')]);
  expect(two.listed).toBe(true);
  expect(names(two)).toEqual(['a.pdf', 'b.pdf']);

  const left = without(two, two.items[0]!.id);
  expect(names(left)).toEqual(['b.pdf']);
  expect(left.listed).toBe(true);
  expect(without(left, left.items[0]!.id)).toEqual(NONE);
});

test('the copy that is kept of a single file is let go of as soon as there are more', () => {
  const one = open({ a: 1000 });
  expect(find(one, 'a').opened!.file).not.toBe(find(one, 'a').file);
  const two = withAdded(one, [file('b.pdf')]);
  expect(find(two, 'a').opened).toEqual({ ...find(one, 'a').opened!, file: find(one, 'a').file });
  expect(find(two, 'a').opened!.file).toBe(find(one, 'a').file);
  // One that was being opened alone when the others came brings its copy in later.
  const late = change(two, 'b', { opened: opened(find(two, 'b').file) });
  expect(find(late, 'b').opened!.file).toBe(find(two, 'b').file);
});

test('a single file that did not open gives way to the next one, and in a list each stays', () => {
  const next = [file('next.pdf')];
  const alone = withAdded(NONE, [file('a.pdf')]);
  expect(names(withAdded(change(alone, 'a', { failure: 'invalid' }), next))).toEqual(['next.pdf']);
  // It is not open yet, or it only wants its password. That is no reason to throw it away.
  expect(names(withAdded(alone, next))).toEqual(['a.pdf', 'next.pdf']);
  expect(names(withAdded(change(alone, 'a', { failure: 'password' }), next))).toEqual(['a.pdf', 'next.pdf']);

  const two = change(withAdded(NONE, [file('a.pdf'), file('b.pdf')]), 'a', { failure: 'invalid' });
  expect(names(withAdded(two, next))).toEqual(['a.pdf', 'b.pdf', 'next.pdf']);
});

test('what is in a folder takes its place, and a single file in it stands alone', () => {
  const folder = withAdded(NONE, [file('Contracts')]);
  const { id } = folder.items[0]!;
  expect(withContents(folder, id, [file('a.pdf')])).toMatchObject({ listed: false, items: [{ file: { name: 'a.pdf' } }] });
  expect(withContents(folder, id, [file('a.pdf'), file('b.pdf')]).listed).toBe(true);
  const amid = withAdded(withAdded(withAdded(NONE, [file('first.pdf')]), [file('Contracts')]), [file('last.pdf')]);
  expect(names(withContents(amid, amid.items[1]!.id, [file('a.pdf'), file('b.pdf')]))).toEqual(['first.pdf', 'a.pdf', 'b.pdf', 'last.pdf']);
});

test('all are opened before the first of them is made smaller, and then one comes after another', () => {
  let files = withAdded(NONE, [file('a.pdf'), file('b.pdf'), file('c.pdf', 100)]);
  const next = () => nameOf(nextOf(files.items, 500, null));
  expect(next()).toBe('a.pdf');
  files = change(files, 'a', { opened: opened(find(files, 'a').file) });
  expect(next()).toBe('b.pdf');
  files = change(files, 'b', { failure: 'invalid' });
  expect(next()).toBe('c.pdf');
  files = change(files, 'c', { opened: opened(find(files, 'c').file) });
  expect(next()).toBe('a.pdf');
  // One that did not open is not tried again, and one that is small enough needs nothing.
  files = change(files, 'a', { made: made(500, 400) });
  expect(next()).toBeNull();
  // Without a limit there is nothing to be made.
  expect(nextOf(open({ a: 1000, b: 1000 }).items, null, null)).toBeNull();
});

test('what was begun is finished first, unless the limit is another one or somebody waits for a password', () => {
  let files = open({ a: 1000, b: 1000 });
  const begun = { id: find(files, 'b').id, limit: 500 };
  const next = (limit = 500) => nameOf(nextOf(files.items, limit, begun));
  expect(next()).toBe('b.pdf');
  expect(next(400)).toBe('a.pdf');
  files = withAdded(files, [file('c.pdf'), file('d.pdf')]);
  expect(next()).toBe('b.pdf');
  expect(next(400)).toBe('c.pdf');
  files = change(files, 'd', { password: 'typed' });
  expect(next()).toBe('d.pdf');
  // It was a wrong one.
  files = change(files, 'd', { failure: 'wrong-password' });
  expect(next()).toBe('b.pdf');
  files = change(files, 'b', { made: made(500, 400) });
  expect(next()).toBe('c.pdf');
});

test('one that has not arrived yet lets the others go first, and until it has only what was made of it before can be had', () => {
  let files = change(withAdded(NONE, [file('a.pdf'), file('b.pdf')]), 'a', { isLate: true });
  const next = () => nameOf(nextOf(files.items, 500, null));
  expect(next()).toBe('b.pdf');
  files = change(files, 'a', { isLate: false });
  expect(next()).toBe('a.pdf');

  // It can also be opened and then not arrive when it is to be made smaller, or was made smaller for another limit before.
  files = change(open({ a: 1000, b: 1000 }), 'a', { isLate: true, made: made(700, 650) });
  expect(next()).toBe('b.pdf');
  files = change(files, 'b', { made: made(500, 400) });
  expect(next()).toBeNull();
  expect(readyFor(files.items, 500).map(({ name }) => name)).toEqual(['b-small.pdf']);
  expect(readyFor(files.items, 700).map(({ name }) => name)).toEqual(['a-small.pdf']);
  files = change(files, 'a', { isLate: false });
  expect(next()).toBe('a.pdf');
});

test('nothing is tried twice for the same limit', () => {
  let files = change(open({ a: 1000 }), 'a', { made: made(500, null) });
  expect(isDue(find(files, 'a'), 500)).toBe(false);
  expect(isDue(find(files, 'a'), 400)).toBe(true);
  files = change(files, 'a', { failed: { limit: 400, reason: 'failed' } });
  expect(isDue(find(files, 'a'), 400)).toBe(false);
  expect(failureFor(find(files, 'a'), 400)).toBe('failed');
  expect(failureFor(find(files, 'a'), 500)).toBeNull();
  // The browser refused, and the person can have it asked again. Until then the file waits, and nothing is wrong with it.
  files = change(files, 'a', { failed: { limit: 400, reason: 'refused' } });
  expect(isDue(find(files, 'a'), 400)).toBe(false);
  expect(failureFor(find(files, 'a'), 400)).toBeNull();
});

test('all that could be opened is handed over, also what stays as it was', () => {
  let files = open({ heavy: 1000, tight: 1000, light: 100, broken: 1000 });
  files = withAdded(files, [file('locked.pdf')]);
  files = change(files, 'locked', { failure: 'password' });
  files = change(files, 'heavy', { made: made(500, 450) });
  files = change(files, 'tight', { made: made(500, null) });
  files = change(files, 'broken', { made: made(700, 650), failed: { limit: 500, reason: 'failed' } });
  const ready = readyFor(files.items, 500);
  expect(ready.map(({ name, before, after, isNew }) => ({ name, before, after, isNew }))).toEqual([
    { name: 'heavy-small.pdf', before: 1000, after: 450, isNew: true },
    { name: 'tight.pdf', before: 1000, after: 1000, isNew: false },
    { name: 'light.pdf', before: 100, after: 100, isNew: false },
  ]);
  expect(ready.map(({ blob }) => blob)).toEqual([find(files, 'heavy').made!.blob, find(files, 'tight').file, find(files, 'light').file]);
  // What was made for another limit would pass for one that keeps this one.
  expect(readyFor(files.items, 400).map(({ name }) => name)).toEqual(['light.pdf']);
  expect(readyFor(files.items, null)).toEqual([]);
});
