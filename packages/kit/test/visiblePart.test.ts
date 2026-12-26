import { afterEach, expect, test, vi } from 'vitest';
import { sightOfWork } from '../src/visiblePart.ts';

afterEach(() => void vi.unstubAllGlobals());

/** What a browser says of a window that is 390 wide and 699 high. The tool begins 56 pixels down on the page, and its toolbar is 190 high. */
interface Said {
  scrollY: number;
  /** Of `visualViewport`: how far down on the page, and how far down in the window. */
  pageTop: number;
  offsetTop: number;
  height: number;
  /** Where the toolbar is said to be. */
  toolbar: number;
  position?: string;
}
/** From where to where the work is seen, measured from the same point as the browser measures it. */
function seen({ scrollY, pageTop, offsetTop, height, toolbar, position = 'sticky' }: Said): [from: number, to: number] {
  const at = (top: number, height = 0) => ({ getBoundingClientRect: () => ({ left: 0, top, bottom: top + height, height }) });
  vi.stubGlobal('window', { scrollY, visualViewport: { pageLeft: 0, offsetLeft: 0, width: 390, pageTop, offsetTop, height } });
  vi.stubGlobal('document', {
    documentElement: { ...at(-scrollY), clientHeight: 699 },
    querySelector: () => ({ ...at(toolbar, 190), parentElement: at(56 - scrollY) }),
  });
  vi.stubGlobal('getComputedStyle', () => ({ position }));
  const { top, bottom } = sightOfWork();
  return [top, bottom];
}

test('the work is seen below the toolbar, wherever that is by now', () => {
  expect(seen({ scrollY: 0, pageTop: 0, offsetTop: 0, height: 699, toolbar: 56 })).toEqual([246, 699]);
  expect(seen({ scrollY: 20, pageTop: 20, offsetTop: 0, height: 699, toolbar: 36 })).toEqual([226, 699]);
  expect(seen({ scrollY: 900, pageTop: 900, offsetTop: 0, height: 699, toolbar: 0 })).toEqual([190, 699]);
});

test('a toolbar that scrolls away with the page covers nothing any more', () => {
  expect(seen({ scrollY: 100, pageTop: 100, offsetTop: 0, height: 699, toolbar: -44, position: 'static' })).toEqual([146, 699]);
  expect(seen({ scrollY: 900, pageTop: 900, offsetTop: 0, height: 699, toolbar: -844, position: 'static' })).toEqual([0, 699]);
});

test('most browsers measure from the corner of the window, whatever part of it is seen', () => {
  expect(seen({ scrollY: 900, pageTop: 1000, offsetTop: 100, height: 369, toolbar: 0 })).toEqual([190, 469]);
  expect(seen({ scrollY: 900, pageTop: 1200, offsetTop: 300, height: 369, toolbar: 0 })).toEqual([300, 669]);
  expect(seen({ scrollY: 900, pageTop: 910, offsetTop: 10, height: 100, toolbar: 0 })).toEqual([110, 110]);
});

// All of it as an iPhone with iOS 27.3 said it, with its keyboard up. It measures from the corner of what is seen.
test('on an iPhone, the toolbar is out of sight when the lower end of the window is seen', () => {
  expect(seen({ scrollY: 1903, pageTop: 1903, offsetTop: 330, height: 369, toolbar: -330 })).toEqual([0, 369]);
  expect(seen({ scrollY: 1009, pageTop: 1009, offsetTop: 47, height: 369, toolbar: -47 })).toEqual([143, 369]);
  expect(seen({ scrollY: 962, pageTop: 962, offsetTop: 0, height: 369, toolbar: 0 })).toEqual([190, 369]);
});

test('right after a scroll, an iPhone says of the toolbar that it has gone along, and nobody believes it', () => {
  // Up from 1903: the toolbar is there again.
  expect(seen({ scrollY: 1009, pageTop: 1903, offsetTop: 330, height: 369, toolbar: 564 })).toEqual([190, 369]);
  // Down from 962, only a little: some of it has gone.
  expect(seen({ scrollY: 1009, pageTop: 962, offsetTop: 0, height: 369, toolbar: -47 })).toEqual([143, 369]);
  // Down from 962 by a lot: it is as far away as when the lower end of the window is seen, and no further.
  expect(seen({ scrollY: 1903, pageTop: 962, offsetTop: 0, height: 369, toolbar: -941 })).toEqual([0, 369]);
  // Of a window that is covered by a strip of only 60, such as the one that comes with a keyboard of its own, no more can go.
  expect(seen({ scrollY: 1903, pageTop: 962, offsetTop: 0, height: 639, toolbar: -941 })).toEqual([130, 639]);
});

test('a page without a toolbar has all of the window for the work', () => {
  seen({ scrollY: 0, pageTop: 0, offsetTop: 0, height: 699, toolbar: 0 });
  vi.stubGlobal('document', { ...document, querySelector: () => null });
  expect(sightOfWork()).toEqual({ left: 0, top: 0, right: 390, bottom: 699 });
});
