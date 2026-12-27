import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, vi } from 'vitest';
import { smoothly } from '../src/bringIntoView.ts';

const root = resolve(import.meta.dirname, '../../..');
const filesWith = (text: RegExp) => (
  globSync('{apps,packages,tools}/*/src/**/*.{ts,tsx,css}', { cwd: root }).filter((file) => text.test(readFileSync(resolve(root, file), 'utf8')))
);

test('nothing scrolls smoothly past the kit, or it would also for people who get sick from it', () => {
  expect(filesWith(/'smooth'|\bscroll-behavior/)).toEqual(['packages/kit/src/bringIntoView.ts']);
});

test('nothing but the kit has an animation: transitions are switched off for those people, and this would not be', () => {
  expect(filesWith(/@keyframes|\banimation:|\.animate\(/)).toEqual(['packages/kit/src/tokens.css']);
});

test('what the pointer is over looks different only where a pointer can be over something', () => {
  // On a phone what was touched last would look like that until something else is touched.
  const hovers = globSync('{apps,packages,tools}/*/src/**/*.css', { cwd: root }).flatMap((file) => {
    const style = readFileSync(resolve(root, file), 'utf8').replace(/\/\*.*?\*\//gs, '');
    const others = style.replace(/@media \(hover: hover\) \{([^{}]*\{[^{}]*\})*\s*\}/g, '');
    expect(others.length, file).toBeGreaterThan(0);
    return (others.match(/[^{};]*:hover[^{}]*/g) ?? []).map((rule) => `${file}: ${rule.trim()}`);
  });
  expect(hovers).toEqual([]);
});

test('a press stops the page where it is as long as it glides, and does nothing to it later', () => {
  vi.useFakeTimers();
  const [press, been] = [() => window.dispatchEvent(new Event('pointerdown')), [] as number[]];
  const page = Object.assign(new EventTarget(), {
    scrollY: 0,
    scrollTo: ({ top, behavior }: ScrollToOptions) => {
      expect(behavior).toBe('instant');
      been.push((page.scrollY = top!));
    },
  });
  vi.stubGlobal('window', page);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));

  for (const place of [0, 480.5]) {
    expect(smoothly()).toBe('smooth');
    page.scrollY = place;
    been.length = 0;
    press();
    press();
    // Firefox stops only if there is somewhere to go.
    expect(been).toEqual([expect.any(Number), place]);
    expect(been[0]).not.toBe(place);
  }

  // By now it is there. The first of two glides does not end the time for the second.
  been.length = 0;
  smoothly();
  vi.advanceTimersByTime(1500);
  smoothly();
  vi.advanceTimersByTime(1500);
  press();
  expect(been).toHaveLength(2);
  smoothly();
  vi.advanceTimersByTime(2000);
  press();
  expect(been).toHaveLength(2);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
