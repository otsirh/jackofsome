import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useProgress } from '../src/said.tsx';
import { runHook } from './hook.ts';

/** What a screen reader gets to read out. */
let said: string[];

beforeEach(() => {
  vi.useFakeTimers();
  said = [];
  vi.stubGlobal('requestAnimationFrame', (act: () => void) => setTimeout(act, 16));
  vi.stubGlobal('document', {
    createElement: () => ({ textContent: '', remove() {} }),
    querySelector: (where: string) => (where.startsWith('body') ? { append: ({ textContent }: { textContent: string }) => void said.push(textContent) } : null),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('of work that takes long a screen reader says after a second how far it has got, and then every ten seconds until it is done', () => {
  const work = runHook(useProgress, 'Page 1 of 9' as string | null);
  work.again('Page 2 of 9');
  vi.advanceTimersByTime(999);
  expect(said).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(said).toEqual(['Page 2 of 9']);
  for (const page of [3, 4, 5]) work.again(`Page ${page} of 9`);
  vi.advanceTimersByTime(9999);
  expect(said).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(said).toEqual(['Page 2 of 9', 'Page 5 of 9']);
  work.again(null);
  vi.advanceTimersByTime(60_000);
  expect(said).toHaveLength(2);
});

test('of work that is done within a second, or given up with its tool, it says nothing', () => {
  const work = runHook(useProgress, 'Reading…' as string | null);
  vi.advanceTimersByTime(900);
  work.again(null);
  vi.advanceTimersByTime(900);
  work.again('Reading…');
  vi.advanceTimersByTime(900);
  work.leave();
  vi.advanceTimersByTime(60_000);
  expect(said).toEqual([]);
});
