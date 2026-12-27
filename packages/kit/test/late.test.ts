import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { arrivalOf, LateError } from '../src/late.ts';
import { chosen } from './gone.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

/** A file that is on its way until the test lets it come, or go missing. */
function onItsWay() {
  let [come, fail] = [() => {}, () => {}];
  const coming = new Promise<ArrayBuffer>((resolve, reject) => {
    come = () => resolve(new ArrayBuffer(1));
    fail = () => reject(new DOMException('', 'NotReadableError'));
  });
  return { file: chosen('contract.pdf', () => coming), come, fail };
}

/** `end` is what comes of the wait for it: `here`, or why nobody waits any longer. Null as long as the wait lasts. */
function wait(file: File, givenUp?: AbortSignal) {
  const wait: { end: unknown } = { end: null };
  arrivalOf(file, givenUp).then(() => (wait.end = 'here'), (error: unknown) => (wait.end = error));
  return wait;
}

test('one that comes in time is waited for, and so is one of which it turns out that it is gone', async () => {
  const [good, bad] = [onItsWay(), onItsWay()];
  const [first, second] = [wait(good.file), wait(bad.file)];
  await pass(9);
  expect([first.end, second.end]).toEqual([null, null]);
  good.come();
  bad.fail();
  await pass(0);
  // Whoever opens it finds out what is wrong with it, and says so.
  expect([first.end, second.end]).toEqual(['here', 'here']);
});

test('one that is not here after ten seconds is late, and it is known when it comes', async () => {
  const { file, come } = onItsWay();
  const first = wait(file);
  await pass(10);
  expect(first.end).toBeInstanceOf(LateError);
  const here = vi.fn();
  void (first.end as LateError).here.then(here);
  await pass(600);
  expect(here).not.toHaveBeenCalled();
  come();
  await pass(0);
  expect(here).toHaveBeenCalled();
});

test('one that has come late has its turn, also where every look into it takes that long', async () => {
  const file = chosen('contract.pdf', () => new Promise((resolve) => setTimeout(() => resolve(new ArrayBuffer(1)), 15_000)));
  const first = wait(file);
  await pass(15);
  expect(first.end).toBeInstanceOf(LateError);
  const second = wait(file);
  await pass(0);
  expect(second.end).toBe('here');
  // By the next time it may have gone silent once more.
  const third = wait(file);
  await pass(10);
  expect(third.end).toBeInstanceOf(LateError);
  await pass(5);
});

test('while one is late the others are waited for only a second, or a folder in the cloud would take ten for each of them', async () => {
  const [first, second, third] = [onItsWay(), onItsWay(), onItsWay()];
  wait(first.file);
  await pass(10);
  const next = wait(second.file);
  await pass(1);
  expect(next.end).toBeInstanceOf(LateError);

  // However it ends, that one is not late any more.
  first.come();
  second.fail();
  await pass(0);
  const last = wait(third.file);
  await pass(9);
  expect(last.end).toBeNull();
  await pass(1);
  expect(last.end).toBeInstanceOf(LateError);
  third.come();
  await pass(0);
});

test('nobody waits any more for one that is given up, and it does not count as late', async () => {
  const [given, before] = [new AbortController(), new AbortController()];
  const file = wait(onItsWay().file, given.signal);
  await pass(9);
  given.abort();
  await pass(0);
  expect(file.end).toBe(given.signal.reason);
  before.abort();
  await expect(arrivalOf(onItsWay().file, before.signal)).rejects.toBe(before.signal.reason);

  await pass(60);
  const next = onItsWay();
  const after = wait(next.file);
  await pass(9);
  expect(after.end).toBeNull();
  next.come();
});

test('a night in which the computer sleeps counts as one second', async () => {
  let wakeUp = () => {};
  vi.stubGlobal('setInterval', (tick: () => void) => {
    wakeUp = tick;
  });
  const { file, come } = onItsWay();
  const first = wait(file);
  for (let night = 0; night < 9; night++) wakeUp();
  await pass(0);
  expect(first.end).toBeNull();
  wakeUp();
  await pass(0);
  expect(first.end).toBeInstanceOf(LateError);
  come();
});
