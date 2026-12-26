import { visiblePart } from '@jackofsome/kit';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { pageAt, visibleCenter } from '../src/viewer.ts';

afterEach(() => vi.unstubAllGlobals());

const page = (left: number, top: number, width: number, height: number) =>
  ({ getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height }) }) as HTMLElement;
/** Two pages as the window has them, at two pixels for a point: a wide one, and under it, after a gap, a narrow one. */
const pages = [page(100, -300, 800, 600), page(300, 320, 400, 500)];
const all = { left: 0, top: -1000, right: 1000, bottom: 1000 };
const at = (x: number, y: number, sight = all) => {
  const { page, x: across, y: down } = pageAt(x, y, pages, 2, sight);
  return [page, across, down];
};

describe('the page at a point of the window', () => {
  test('is the one the point is on, and the place on it is in points', () => {
    expect(at(100, -300)).toEqual([0, 0, 0]);
    expect(at(500, 100)).toEqual([0, 200, 200]);
    expect(at(500, 420)).toEqual([1, 100, 50]);
  });

  test('between two pages it is the nearer one', () => {
    expect(at(500, 308)).toEqual([0, 200, 304]);
    expect(at(500, 312)).toEqual([1, 100, -4]);
  });

  test('above the first page and under the last it is that one', () => {
    expect(at(500, -900)[0]).toBe(0);
    expect(at(500, 900)[0]).toBe(1);
  });

  test('beside a page it is still that one, even where the one above is nearer', () => {
    expect(at(890, 330)).toEqual([1, 295, 5]);
    expect(at(0, 330)).toEqual([1, -150, 5]);
  });

  test('out of sight it is where the point would come into sight', () => {
    const sight = { left: 0, top: 60, right: 1000, bottom: 600 };
    expect(at(500, -900, sight)).toEqual(at(500, 60, sight));
    expect(at(-700, 5000, sight)).toEqual(at(0, 600, sight));
    expect(at(4000, 400, sight)).toEqual(at(1000, 400, sight));
  });

  test('a page that cannot be seen is not it, however near, as long as another one can', () => {
    expect(at(500, 318, { ...all, bottom: 319 })).toEqual([0, 200, 309]);
    expect(at(500, 302, { ...all, top: 301 })).toEqual([1, 100, -9]);
    // The narrow page starts further to the right than the window reaches.
    expect(at(150, 400, { ...all, right: 200 })).toEqual([0, 25, 350]);
    expect(at(500, 312, { ...all, top: 305, bottom: 315 })).toEqual([1, 100, -4]);
  });

  test('a page that is not there yet is passed over', () => {
    expect(pageAt(500, 100, [null, ...pages], 2, all).page).toBe(1);
  });
});

describe('what a person sees', () => {
  /** The window after a pinch: it shows this much of the page, which is scrolled down by 500. Without one it is 1000 by 700. */
  const pinched = (offsetLeft: number, offsetTop: number, width: number, height: number, isIphone: boolean) => {
    // An iPhone measures the places of elements from the corner of what is seen, and all others from that of the window.
    const [right, down] = isIphone ? [offsetLeft, offsetTop] : [0, 0];
    vi.stubGlobal('document', { documentElement: page(-right, -500 - down, 1000, 2000) });
    // Safari on a computer too gives the size of the visible part as that of the window.
    vi.stubGlobal('window', { innerWidth: width, innerHeight: height, visualViewport: { offsetLeft, offsetTop, pageLeft: offsetLeft, pageTop: 500 + offsetTop, width, height } });
    const moved = (left: number, top: number, width: number, height: number) => page(left - right, top - down, width, height);
    return { moved, viewer: moved(0, -500, 1000, 2000), pages: [moved(100, -300, 800, 600), moved(300, 320, 400, 500)] };
  };

  test.each([['an iPhone', true], ['any other device', false]])('is as much of the pages as fits in the window, on %s', (_, isIphone) => {
    const { viewer, moved } = pinched(0, 0, 1000, 700, isIphone);
    expect(visiblePart(viewer)).toEqual({ left: 0, top: 0, right: 1000, bottom: 700 });
    expect(visiblePart(moved(0, 160, 1000, 300))).toEqual({ left: 0, top: 160, right: 1000, bottom: 460 });
  });

  test.each([['an iPhone', true], ['any other device', false]])('is less than that after a pinch, and something new goes in the middle of it, on %s', (_, isIphone) => {
    const { viewer, pages } = pinched(600, 400, 250, 175, isIphone);
    expect(visiblePart(viewer)).toEqual(isIphone ? { left: 0, top: 0, right: 250, bottom: 175 } : { left: 600, top: 400, right: 850, bottom: 575 });
    expect(visibleCenter(viewer, pages, 2)).toMatchObject({ page: 1, x: (725 - 300) / 2, y: (487.5 - 320) / 2 });
  });
});
