import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { orGivenUp } from '../src/orGivenUp.ts';

let stop: AbortController;
beforeEach(() => {
  vi.useFakeTimers();
  stop = new AbortController();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('work that nobody gives up may take as long as it likes, and one that was given up holds up the next for three seconds', async () => {
  const ended = vi.fn();
  orGivenUp(() => new Promise(() => {}), stop.signal).catch(ended);
  await vi.advanceTimersByTimeAsync(600_000);
  stop.abort();
  await vi.advanceTimersByTimeAsync(2900);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  expect(ended).toHaveBeenCalledWith(stop.signal.reason);
});

test('as soon as it is done, and has let go of its memory, the next one goes on', async () => {
  let finish = () => {};
  const work = orGivenUp(() => new Promise<string>((resolve) => (finish = () => resolve('opened'))), stop.signal);
  stop.abort();
  finish();
  // Without any time passing. What came of it is of no use to anybody.
  await expect(work).rejects.toBe(stop.signal.reason);
});

test('nothing waits for work that is over, for that would hold on to all that the tool had in its list', async () => {
  let finish = () => {};
  const given = orGivenUp(() => new Promise<void>((resolve) => (finish = resolve)), stop.signal);
  const [done, failed] = [orGivenUp(async () => {}, stop.signal), orGivenUp(() => Promise.reject(new Error('damaged')), stop.signal)];
  await done;
  await expect(failed).rejects.toThrow('damaged');
  // A tool gives up all that it has begun, also what was done long ago.
  stop.abort();
  expect(vi.getTimerCount()).toBe(1);
  finish();
  await expect(given).rejects.toBe(stop.signal.reason);
  expect(vi.getTimerCount()).toBe(0);
});

test('what was given up while it waited for its turn does not begin', async () => {
  const work = vi.fn();
  stop.abort();
  await expect(orGivenUp(work, stop.signal)).rejects.toBe(stop.signal.reason);
  expect(work).not.toHaveBeenCalled();
});

test('what comes of the work, or goes wrong with it, is passed on', async () => {
  expect(await orGivenUp(async () => 'opened', stop.signal)).toBe('opened');
  await expect(orGivenUp(() => Promise.reject(new Error('damaged')), stop.signal)).rejects.toThrow('damaged');
});

test('a night in which the computer sleeps is no time for it to let go', async () => {
  let wakeUp = () => {};
  vi.stubGlobal('setInterval', (tick: () => void) => {
    wakeUp = tick;
  });
  const ended = vi.fn();
  orGivenUp(() => new Promise(() => {}), stop.signal).catch(ended);
  stop.abort();
  wakeUp();
  await vi.advanceTimersByTimeAsync(3000);
  expect(ended).not.toHaveBeenCalled();
  wakeUp();
  wakeUp();
  await vi.advanceTimersByTimeAsync(0);
  expect(ended).toHaveBeenCalledWith(stop.signal.reason);
});
