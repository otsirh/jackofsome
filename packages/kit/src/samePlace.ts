import { useEffect, useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react';
import { later } from './later.ts';
import { onWindow } from './onWindow.ts';
import { lineOf, lowestEnd, reachOf, roomBelow, sightOfWork, visibleWindow, type Sight } from './visiblePart.ts';

type Sheets = readonly (HTMLElement | null)[];

/** A point of a document, and where it is seen. All numbers are shares: of the sheet, and of what is seen. */
interface Place {
  sheet: number;
  across: number;
  down: number;
  fromLeft: number;
  /** Null as long as nobody has scrolled. Then the start of the document stays in sight, whatever its size. */
  fromTop: number | null;
  /** What the person types in or has selected, if the point is the middle of that. */
  thing: Element | undefined;
}

interface Laid {
  /** What the sheets lie in. If they are wider than the window, it scrolls them sideways. */
  viewer: RefObject<HTMLElement | null>;
  /** From the first one to the last, one under another. */
  sheets: () => Sheets;
  /** What the person has selected, if there is anything. */
  selected: () => Element | null;
  /** All that the size of the sheets depends on. When this is another one, all of them have another size. */
  size: string;
}

/**
 * Keeps what a person looks at in its place when all sheets of a document change their size: after "+", or when a phone is
 * turned. The browser leaves the page scrolled by as many pixels as before, and then page 7 stands where page 12 was.
 *
 * What the person types in or has selected stays where it is, and all of it in sight. If it is out of sight already, the
 * middle of what is seen stays.
 */
export function useSamePlace({ viewer, sheets, selected, size }: Laid): void {
  const place = useRef<Place | null>(null);
  /** How wide the viewer was when the sheets got their size. */
  const width = useRef<number>(null);

  const keep = () => {
    if (!place.current) return;
    // At the top of the page the toolbar stands lower than elsewhere, and what is seen of the work begins below it. So the
    // first time only leads near the place.
    for (let time = 0; time < 2; time++) goBack(place.current, viewer.current!, sheets());
  };
  const look = useEffectEvent(() => {
    const element = viewer.current;
    // The sheets are still to follow the new width. Until they do, it is the browser that scrolls and not the person. And while
    // the page is printed, they lie on paper, which can be as wide as the viewer was.
    if (element?.clientWidth !== width.current || matchMedia('print').matches) return;
    if (turn) return keep();
    const focused = element.contains(document.activeElement) ? document.activeElement : null;
    // A text that is being typed stands in a frame with its buttons.
    const things = [focused, selected()].map((thing) => thing?.closest('[data-draft]') ?? thing);
    place.current = placeOf(things, sheets());
  });
  useEffect(() => {
    const act = () => look();
    const view = window.visualViewport!;
    const stops = [onWindow('scroll', act), onWindow('focusin', act)];
    // On a page that was made larger with two fingers, what is seen moves without the page.
    for (const type of ['scroll', 'resize']) view.addEventListener(type, act);
    return () => {
      for (const stop of stops) stop();
      for (const type of ['scroll', 'resize']) view.removeEventListener(type, act);
    };
  }, []);

  useLayoutEffect(() => {
    const { clientWidth } = viewer.current!;
    if (width.current !== null && clientWidth !== width.current) beginTurn();
    width.current = clientWidth;
    keep();
  }, [size]);
  // Another thing may be selected now.
  useEffect(() => look());
}

function placeOf(things: (Element | null)[], sheets: Sheets): Place {
  const sight = sightOfWork();
  // Also under the keyboard of a phone. What is typed in comes up from there, and that has often not happened yet.
  const lowest = Math.max(sight.bottom, visibleWindow().top + document.documentElement.clientHeight / window.visualViewport!.scale);
  const isSeen = (thing: Element) => {
    const { x, y } = pointOf(thing);
    return x > sight.left && x < sight.right && y > sight.top && y < lowest;
  };
  const thing = things.find((thing) => thing !== null && isSeen(thing)) ?? undefined;
  const { x, y } = thing ? pointOf(thing) : middleOf(sight);
  const sheet = sheetAt(y, sheets);
  const box = sheets[sheet]!.getBoundingClientRect();
  return {
    sheet,
    across: (x - box.left) / box.width,
    down: (y - box.top) / box.height,
    fromLeft: shareOf(x, sight.left, sight.right),
    fromTop: thing || window.scrollY > 0 ? shareOf(y, sight.top, sight.bottom) : null,
    thing,
  };
}

/** What of a thing stays in its place: its middle, or the last line of a text if that is where the next letter comes. */
function pointOf(thing: Element): { x: number; y: number } {
  const [box, input] = [thing.getBoundingClientRect(), typedAtEnd(thing)];
  return input ? { ...middleOf(box), y: box.bottom - lineOf(input) / 2 } : middleOf(box);
}

/** What somebody types in, if the thing is a text on a page or a picture and its next letter comes at its end. */
function typedAtEnd(thing: Element): HTMLTextAreaElement | null {
  const input = thing.querySelector('textarea');
  return input?.selectionEnd === input?.value.length ? input : null;
}

/** Where a number is on the way from one to another. On a phone that lies on its side nothing at all may be left between them. */
const shareOf = (value: number, from: number, to: number) => (value - from) / (to - from || 1);

function goBack({ sheet, across, down, fromLeft, fromTop, thing }: Place, viewer: HTMLElement, sheets: Sheets): void {
  const sight = sightOfWork();
  const box = sheets[sheet]!.getBoundingClientRect();
  let x = box.left + box.width * across - (sight.left + (sight.right - sight.left) * fromLeft);
  let y = box.top + box.height * down - (sight.top + (sight.bottom - sight.top) * (fromTop ?? 0));
  // With its buttons, if all that has room. Above the keyboard of a phone on its side there is sometimes only room for a line.
  for (const part of thing?.isConnected ? [reachOf(thing), thing.getBoundingClientRect()] : []) {
    x = towards(x, [part.left, part.right], [sight.left, sight.right]);
    const lowest = sight.bottom - roomBelow(sight);
    const input = part.bottom - part.top > lowest - sight.top && typedAtEnd(thing!);
    y = input ? part.bottom - lowestEnd(input, sight) : towards(y, [part.top, part.bottom], [sight.top, lowest]);
  }
  const before = viewer.scrollLeft;
  viewer.scrollTo({ left: Math.round(before + x), behavior: 'instant' });
  x -= viewer.scrollLeft - before;
  if (fromTop === null) y = 0;
  if (window.visualViewport!.scale > 1) return lead(x, y);
  // Not `scrollBy()`: Safari adds up all of these in a frame, also what another one had asked for past the end of the page.
  // And whole pixels: it cuts off the rest, and after some presses on "+" the place would be further up by as many pixels.
  window.scrollTo({ top: Math.round(window.scrollY + y), behavior: 'instant' });
}

/**
 * Moves what is seen of a page that was made larger with two fingers. `scrollTo()` is about the window, and in Chromium it
 * leaves alone what is seen of that. Only an element that is led into sight takes it along.
 */
function lead(x: number, y: number): void {
  const page = document.documentElement.getBoundingClientRect();
  const middle = middleOf(visibleWindow());
  const mark = document.body.appendChild(document.createElement('span'));
  Object.assign(mark.style, { position: 'absolute', left: `${middle.x + x - page.left}px`, top: `${middle.y + y - page.top}px` });
  mark.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  mark.remove();
}

/** How far to scroll, as near to `way` as it can be, so that all of something is seen. If it has no room, so that nothing else is. */
function towards(way: number, [from, to]: [number, number], [start, end]: [number, number]): number {
  const [least, most] = to - from > end - start ? [from - start, to - end] : [to - end, from - start];
  return Math.max(least, Math.min(most, way));
}

const middleOf = ({ left, top, right, bottom }: Sight) => ({ x: (left + right) / 2, y: (top + bottom) / 2 });

/** The first sheet that reaches down to this height, or the last one. Of thousands it measures only a few. */
function sheetAt(y: number, sheets: Sheets): number {
  let [first, last] = [0, sheets.length - 1];
  while (first < last) {
    const middle = (first + last) >> 1;
    if (sheets[middle]!.getBoundingClientRect().bottom < y) first = middle + 1;
    else last = middle;
  }
  return first;
}

/**
 * Whoever prints is still at the same place afterwards, in every tool. For the paper the browser lays out the page itself, and
 * there it is often only a sheet long. Then it leaves it scrolled no further than that went: Chromium at once, and an iPhone
 * 0.05 seconds after it has told the page that all is over (seen in Chromium 158 and iOS 27.3).
 */
export function stayWhenPrinted(): void {
  let top = 0;
  onWindow('beforeprint', () => {
    top = window.scrollY;
    // A slow phone tells the page only when it is on the screen again, and before it says that all is over, that the paper has
    // scrolled it. And choosing a printer may take any time.
    beginTurn({ lasts: true });
  });
  onWindow('afterprint', () => {
    const goBack = () => window.scrollTo({ top, behavior: 'instant' });
    window.addEventListener('scroll', goBack, { signal: beginTurn() });
    goBack();
  });
}

/**
 * So long after the window has got another width, or the page was printed, it is not the person who scrolls, in milliseconds.
 * When an iPhone has finished turning, it goes to where it would have the page, by the sizes from before. That is 0.3 seconds
 * after the page has heard of the turn (seen in iOS 27.3).
 */
const LONGEST_TURN = 1000;
let turn: AbortController | undefined;
/** Whether the page is being printed, or has just been printed or turned. Its place is kept here then, and nobody else scrolls to help. */
export const isTurning = (): boolean => turn !== undefined;

/** It returns the signal that this is over. One that `lasts` is ended by no time, only by the person or by the next one. */
function beginTurn({ lasts = false } = {}): AbortSignal {
  endTurn();
  turn = new AbortController();
  const { signal } = turn;
  for (const type of ['pointerdown', 'wheel', 'keydown']) window.addEventListener(type, endTurn, { capture: true, passive: true, signal });
  // On a slow phone a page that has just been turned is busy for longer than that, and hears only afterwards what the browser did.
  if (!lasts) signal.addEventListener('abort', later(LONGEST_TURN, endTurn));
  return signal;
}

/** From now on, whoever scrolls the page means it: the person, or the site, which leads them somewhere. */
export function endTurn(): void {
  turn?.abort();
  turn = undefined;
}
