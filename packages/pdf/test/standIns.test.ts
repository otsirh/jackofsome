import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

/** Node has them, and gives them back after every test. */
const PLACES = { withResolvers: Promise, transferToFixedLength: ArrayBuffer.prototype };
type Name = keyof typeof PLACES;
const names = Object.keys(PLACES) as Name[];
const own = names.map((name) => Object.getOwnPropertyDescriptor(PLACES[name], name)!);
const giveBack = () => names.forEach((name, index) => Object.defineProperty(PLACES[name], name, own[index]!));
afterEach(giveBack);

/** Runs the stand-ins, as an old browser does that does not have these. */
async function runWithout(...missing: Name[]) {
  for (const name of missing) Reflect.deleteProperty(PLACES[name], name);
  vi.resetModules();
  return import('../src/standIns.ts');
}
const descriptors = () => names.map((name) => Object.getOwnPropertyDescriptor(PLACES[name], name));

test('what a browser has is left alone', async () => {
  const { wereNeeded } = await runWithout();
  expect(wereNeeded).toBe(false);
  expect(descriptors()).toEqual(own);
});

test.each(names)('of two functions, only the one that is missing is added: %s', async (missing) => {
  const { wereNeeded } = await runWithout(missing);
  expect(wereNeeded).toBe(true);
  expect(names.filter((_, index) => descriptors()[index]!.value !== own[index]!.value)).toEqual([missing]);
});

test('from the outside they look like the ones of a browser', async () => {
  await runWithout(...names);
  const outside = ({ value, ...rest }: PropertyDescriptor) => ({ ...rest, name: value.name, length: value.length, canBeCalledWithNew: 'prototype' in value });
  expect(descriptors().map((descriptor) => outside(descriptor!))).toEqual(own.map(outside));
});

describe.each(['Node’s own', 'stand-in'])('%s', (which) => {
  // The same questions to both. What Node answers is right.
  beforeEach(async () => {
    if (which === 'stand-in') await runWithout(...names);
  });

  describe('Promise.withResolvers', () => {
    interface Settled {
      promise: Promise<unknown>;
      resolve: (value: unknown) => void;
      reject: (reason: unknown) => void;
    }
    const withResolvers = (kind: unknown = Promise): Settled => (Reflect.get(Promise, 'withResolvers') as (this: unknown) => Settled).call(kind);

    test('gives a promise and the two ways to settle it', async () => {
      const [kept, broken] = [withResolvers(), withResolvers()];
      expect(Object.keys(kept)).toEqual(['promise', 'resolve', 'reject']);
      kept.resolve('here');
      kept.reject('too late');
      broken.reject('gone');
      await expect(kept.promise).resolves.toBe('here');
      await expect(broken.promise).rejects.toBe('gone');
    });

    test('makes a promise of the kind it is asked of, and nothing of another kind', () => {
      class Own extends Promise<unknown> {}
      expect(withResolvers(Own).promise).toBeInstanceOf(Own);
      expect(withResolvers().promise).not.toBeInstanceOf(Own);
      expect(() => withResolvers({})).toThrow(TypeError);
      expect(() => withResolvers(null)).toThrow(TypeError);
    });
  });

  describe('ArrayBuffer.prototype.transferToFixedLength', () => {
    const transfer = (buffer: unknown, ...length: unknown[]): ArrayBuffer =>
      (Reflect.get(ArrayBuffer.prototype, 'transferToFixedLength') as (this: unknown, ...length: unknown[]) => ArrayBuffer).apply(buffer, length);
    const bytes = () => Uint8Array.of(1, 2, 3, 4).buffer;

    test.each([
      ['as long as it was', [], [1, 2, 3, 4]],
      ['as long as it was, said with undefined', [undefined], [1, 2, 3, 4]],
      ['shorter', [3], [1, 2, 3]],
      ['longer', [6], [1, 2, 3, 4, 0, 0]],
      ['empty', [0], []],
      ['of a length with a fraction', [2.9], [1, 2]],
      ['of a length in words', ['2'], [1, 2]],
      ['of no length at all', [NaN], []],
    ])('hands the bytes over, %s', (_, length, expected) => {
      const before = bytes();
      const after = transfer(before, ...length);
      expect([...new Uint8Array(after)]).toEqual(expected);
      // The old one has nothing any more, and cannot be used.
      expect(before.byteLength).toBe(0);
      expect(() => new Uint8Array(before)).toThrow(TypeError);
    });

    test.each([-1, Infinity, 2 ** 53])('leaves everything as it is for a length that cannot be: %s', (length) => {
      const buffer = bytes();
      expect(() => transfer(buffer, length)).toThrow(RangeError);
      expect([...new Uint8Array(buffer)]).toEqual([1, 2, 3, 4]);
    });

    test('hands nothing over twice', () => {
      const buffer = bytes();
      transfer(buffer);
      expect(() => transfer(buffer)).toThrow(TypeError);
      expect(() => transfer(buffer, 2)).toThrow(TypeError);
    });

    test('takes nothing but a buffer', () => {
      expect(() => transfer({ byteLength: 4 })).toThrow(TypeError);
      expect(() => transfer(Uint8Array.of(1, 2))).toThrow(TypeError);
      expect(() => transfer(null)).toThrow(TypeError);
    });
  });
});
