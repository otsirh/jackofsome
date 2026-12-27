import { afterEach, expect, test, vi } from 'vitest';
import { toolStorage } from '../src/storage.ts';

afterEach(() => void vi.unstubAllGlobals());

const storage = toolStorage('resize');
/** What a browser would have kept under this name. */
const keep = (text: string | null) => vi.stubGlobal('localStorage', { getItem: (name: string) => (name === 'jackofsome:resize:form' ? text : null) });

test('what was kept comes back field by field', () => {
  keep('{"bytes":"5","unit":"kb"}');
  expect(storage.getFields('form')).toEqual({ bytes: '5', unit: 'kb' });
  expect(storage.getFields('another')).toEqual({});
});

test.each([null, '', '{', 'null', '5', 'true', '"5"', '[]', '{"bytes":'])('whatever lies there instead, its fields can be asked for: %s', (text) => {
  keep(text);
  const { bytes } = storage.getFields<{ bytes: string }>('form');
  expect(bytes).toBeUndefined();
});

test('a browser that keeps nothing, or lets nobody ask, has nothing to give back', () => {
  vi.stubGlobal('localStorage', undefined);
  expect(storage.getFields('form')).toEqual({});
  expect(storage.get('form')).toBeNull();
  expect(storage.set('form', '{}')).toBe(false);
  expect(() => storage.remove('form')).not.toThrow();
});
