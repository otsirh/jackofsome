import { beforeEach, describe, expect, test, vi } from 'vitest';
import { glide, glideOn } from '../src/bringIntoView.ts';
import { stayWhenPrinted } from '../src/samePlace.ts';
import { filesOf, read } from './code.ts';

const filesWith = (text: RegExp) => filesOf('{apps,packages,tools}/*/src/**/*.{ts,tsx,css}').filter((file) => text.test(read(file)));

test('nothing scrolls smoothly past the kit, or it would also for people who get sick from it', () => {
  expect(filesWith(/'smooth'|\bscroll-behavior/)).toEqual(['packages/kit/src/bringIntoView.ts']);
});

test('nothing but the kit has an animation: transitions are switched off for those people, and this would not be', () => {
  expect(filesWith(/@keyframes|\banimation:|\.animate\(/)).toEqual(['packages/kit/src/tokens.css']);
});

test('what the pointer is over looks different only where a pointer can be over something', () => {
  // On a phone what was touched last would look like that until something else is touched.
  const hovers = filesOf('{apps,packages,tools}/*/src/**/*.css').flatMap((file) => {
    const style = read(file).replace(/\/\*.*?\*\//gs, '');
    const others = style.replace(/@media \(hover: hover\) \{([^{}]*\{[^{}]*\})*\s*\}/g, '');
    expect(others.length, file).toBeGreaterThan(0);
    return (others.match(/[^{};]*:hover[^{}]*/g) ?? []).map((rule) => `${file}: ${rule.trim()}`);
  });
  expect(hovers).toEqual([]);
});

describe('the page goes somewhere by itself', () => {
  /** Where the page was sent at once, and how it was led. */
  const [been, led] = [[] as number[], vi.fn()];
  const page = Object.assign(new EventTarget(), {
    scrollY: 0,
    scrollTo: ({ top, behavior }: ScrollToOptions) => {
      expect(behavior).toBe('instant');
      been.push((page.scrollY = top!));
    },
  });
  let wantsLess = false;
  const tell = (type: string) => window.dispatchEvent(new Event(type));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', page);
    vi.stubGlobal('matchMedia', () => ({ matches: wantsLess }));
    vi.stubGlobal('requestAnimationFrame', (act: () => void) => setTimeout(act, 16));
    vi.stubGlobal('cancelAnimationFrame', clearTimeout);
    [wantsLess, page.scrollY, been.length] = [false, 0, 0];
    led.mockClear();
    return () => {
      // What is still on its way arrives, and the next test begins anew.
      vi.runAllTimers();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    };
  });

  test('and glides there, or is there at once for whoever wants less movement', () => {
    glide(led);
    wantsLess = true;
    glide(led);
    expect(led.mock.calls).toEqual([['smooth'], ['auto']]);
  });

  test.each([0, 480.5])('and a press stops it where it is: %s', (place) => {
    glide(led);
    page.scrollY = place;
    tell('pointerdown');
    tell('pointerdown');
    // Firefox stops only if there is somewhere to go.
    expect(been).toEqual([expect.any(Number), place]);
    expect(been[0]).not.toBe(place);
  });

  test('also after a key was pressed', () => {
    glide(led);
    tell('keydown');
    tell('pointerdown');
    expect(been).toHaveLength(2);
  });

  test('and a press that comes later does nothing to it', () => {
    glide(led);
    vi.advanceTimersByTime(1500);
    // The first of two does not end the time for the second.
    glide(led);
    vi.advanceTimersByTime(1500);
    tell('pointerdown');
    expect(been).toHaveLength(2);
    glide(led);
    vi.advanceTimersByTime(2000);
    tell('pointerdown');
    expect(been).toHaveLength(2);
  });

  test('and goes on when it was moved meanwhile, to where it was last going', () => {
    const other = vi.fn();
    glide(other);
    glide(led);
    glideOn();
    glideOn();
    expect(led.mock.calls).toEqual([['smooth'], ['smooth'], ['smooth']]);
    expect(other).toHaveBeenCalledOnce();
  });

  test('and is told so once more two frames later: Chrome may have given up by then, if it was moved on the way', () => {
    vi.stubGlobal('navigator', { userAgentData: {} });
    glide(led);
    vi.advanceTimersByTime(16);
    expect(led).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(16);
    expect(led).toHaveBeenCalledTimes(2);
    glideOn();
    vi.advanceTimersByTime(1900);
    expect(led).toHaveBeenCalledTimes(4);
    // There is only one place to go to.
    const other = vi.fn();
    glide(led);
    glide(other);
    vi.advanceTimersByTime(1900);
    expect(led).toHaveBeenCalledTimes(5);
    expect(other).toHaveBeenCalledTimes(2);
  });

  test('but not in Safari, which would not get there then if it has a lot to do', () => {
    glide(led);
    vi.advanceTimersByTime(1900);
    expect(led).toHaveBeenCalledOnce();
    glideOn();
    vi.advanceTimersByTime(90);
    expect(led).toHaveBeenCalledTimes(2);
  });

  test.each([
    ['somebody has stopped it', () => tell('pointerdown')],
    ['somebody scrolls', () => tell('wheel')],
    ['somebody presses a key', () => tell('keydown')],
    ['it has long been there', () => vi.advanceTimersByTime(2000)],
    ['it has just been printed, and is being put back to where it was before', () => {
      stayWhenPrinted();
      tell('beforeprint');
      tell('afterprint');
    }],
  ])('but not if %s', (_, happens) => {
    glide(led);
    happens();
    led.mockClear();
    glideOn();
    vi.advanceTimersByTime(100);
    expect(led).not.toHaveBeenCalled();
  });

  test('and there is nowhere to go on to for whoever was there at once', () => {
    wantsLess = true;
    glide(led);
    glideOn();
    expect(led).toHaveBeenCalledOnce();
  });
});
