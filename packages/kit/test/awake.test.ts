import { afterEach, expect, test, vi } from 'vitest';
import { afterAwake } from '../src/awake.ts';

const act = vi.fn();
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  act.mockClear();
});

test('it is done once, after so many seconds', () => {
  vi.useFakeTimers();
  afterAwake(3, act);
  vi.advanceTimersByTime(2999);
  expect(act).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(act).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(60_000);
  expect(act).toHaveBeenCalledTimes(1);
});

test('it is not done once nobody needs it any more', () => {
  vi.useFakeTimers();
  afterAwake(3, act)();
  vi.advanceTimersByTime(60_000);
  expect(act).not.toHaveBeenCalled();
});

test('a night in which the computer sleeps counts as one second, because a browser makes up for it with one call', () => {
  let wakeUp = () => {};
  vi.stubGlobal('setInterval', (tick: () => void) => {
    wakeUp = tick;
  });
  afterAwake(3, act);
  wakeUp();
  wakeUp();
  expect(act).not.toHaveBeenCalled();
  wakeUp();
  expect(act).toHaveBeenCalledTimes(1);
});
