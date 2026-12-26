import { afterEach, expect, test, vi } from 'vitest';
import { inPage } from '../src/canvas.ts';

afterEach(() => void vi.unstubAllGlobals());

/** An empty page, and a canvas outside of it. */
function start() {
  const page = new Set<unknown>();
  vi.stubGlobal('document', { body: { append: (one: unknown) => page.add(one) } });
  const canvas = { hidden: false, dir: '', remove: () => page.delete(canvas) };
  return { page, canvas: canvas as unknown as HTMLCanvasElement };
}

test('a canvas is in the page while something is drawn on it, and out of sight', () => {
  const { page, canvas } = start();
  const result = inPage(canvas, () => {
    expect([...page]).toEqual([canvas]);
    expect(canvas).toMatchObject({ hidden: true, dir: 'ltr' });
    return 'drawn';
  });
  expect(result).toBe('drawn');
  expect(page.size).toBe(0);
  // It may be for the page after all, once it is finished.
  expect(canvas.hidden).toBe(false);
});

test('it does not stay there if the drawing fails', () => {
  const { page, canvas } = start();
  expect(() => inPage(canvas, () => {
    throw new Error('No room');
  })).toThrow('No room');
  expect(page.size).toBe(0);
});
