import { useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { flushSync } from 'react-dom';
import { belongsToField, belongsToInputMethod, historyShortcut } from './keys.ts';
import { onWindow } from './onWindow.ts';
import { DOUBLE_CLICK, isSecondPress, NEAR } from './secondPress.ts';
import { areasUnder, DRAWING, endPress, glass, useOnePointer, type Line, type Options, type watchGlass } from './useOnePointer.ts';

interface TwoClicks<What extends unknown[]> extends Line<What> {
  /** Whether a click there begins something: with a tool that draws, on an empty place, and with nothing chosen that it would let go of. */
  waits: (...what: What) => boolean;
  /** Whether what has been drawn so far is too small to be anything. Then the press was only a click. */
  isNothing: () => boolean;
  /**
   * From now on this waits for the next press, after one of a `mouse`, a `pen` or by `touch`: that is to be said, and where
   * nothing hovers, a mark has to show where it began. Null once it is over, whatever has come of it.
   */
  onWait: (by: string | null) => void;
}

/** What there is only one of, however many pages there are to draw on. */
export interface Corners {
  /** Leaves nothing of what waits. */
  giveUp: (() => void) | null;
  /** The last press that was let go where it came down. */
  last: { x: number; y: number; time: number } | null;
}

interface Press<What> {
  event: PointerEvent;
  what: What;
  /** It is a second one in the place of the last, and so a part of a double click. */
  again: boolean;
  /** Whether it can set the first corner, whether it is there for the second one, and whether it is so wherever it is let go. */
  sets: boolean;
  puts: boolean;
  slips: boolean;
  /** Whether it has gone too far for a click by now. */
  strays: boolean;
  /** Whether the finger came only to stop a page that was gliding. */
  stops: () => boolean;
}

/**
 * Not everybody can hold a button down while they move, or a finger on the glass. So two clicks draw what a drag from the
 * one to the other draws: the first one sets a corner, and what is drawn goes along with the mouse until the second one.
 * And what was lifted with a button goes along until the next press puts it down.
 *
 * What is drawn is the same as by a drag, because the tool hears the same of both: `begin`, `move` and `end`. What
 * `onePointer` keeps from being a press, such as the palm beside a pen, is not heard of here, and so it is no click either.
 *
 * Apart from the hook, so that it can be tested without a page.
 */
export function twoClicks<What extends unknown[]>(hands: ReturnType<typeof watchGlass>, corners: Corners, line: () => TwoClicks<What>) {
  let waiting: { by: string; what: What; lifted: boolean } | null = null;
  let press: Press<What> | null = null;
  /** Where the mouse is. A finger or a pen that has left is nowhere. */
  let mouse: PointerEvent | null = null;
  /** The click on the button that has lifted something. */
  let lifting: MouseEvent | null = null;

  const isAgain = (event: PointerEvent): boolean => {
    const { last } = corners;
    const isNear = last !== null && Math.hypot(event.clientX - last.x, event.clientY - last.y) <= NEAR;
    return (isNear && event.timeStamp - last.time < DOUBLE_CLICK) || isSecondPress(event);
  };
  const clicked = ({ clientX: x, clientY: y, timeStamp: time }: MouseEvent) => (corners.last = { x, y, time });

  const wait = (by: string, what: What, lifted = false) => {
    waiting = { by, what, lifted };
    corners.giveUp = giveUp;
    line().onWait(by);
  };
  const isOver = () => {
    waiting = null;
    corners.giveUp = null;
    line().onWait(null);
  };
  const drop = () => {
    press = null;
    line().drop();
    isOver();
  };
  /** Nobody makes a double click with something else in between. */
  const giveUp = () => {
    if (!waiting) return;
    corners.last = null;
    drop();
  };
  const put = (event: PointerEvent) => {
    line().end(event);
    isOver();
  };
  /** The press has come to nothing, and only the mark is to be seen again. */
  const waitOn = () => line().onWait(waiting!.by);

  return {
    isWaiting: () => waiting !== null,
    giveUp,

    /** `isBeside` what can be drawn on, no drag begins. So there the press sets the second corner wherever it slips to. */
    begin(event: PointerEvent, isBeside: boolean, ...what: What): void {
      const again = isAgain(event);
      if (!waiting) corners.giveUp?.();
      const areas = areasUnder(event);
      const glides = hands.isGliding(areas, event.timeStamp);
      const puts = waiting !== null;
      press = {
        event, what, again, puts, sets: !puts && !again && line().waits(...what), slips: isBeside || waiting?.lifted === true, strays: false,
        stops: () => event.pointerType === 'touch' && (glides || hands.hasGlided(areas, event.timeStamp)),
      };
      if (puts) line().move(event);
      else line().begin(event, ...what);
    },

    move(event: PointerEvent): void {
      if (!press) return;
      const { event: from, what, puts, slips } = press;
      press.strays ||= Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) > DRAWING;
      if (press.strays && puts && !slips) {
        const drag = { ...press, puts: false };
        drop();
        press = drag;
        line().begin(from, ...what);
      }
      line().move(event);
    },

    end(event: PointerEvent): void {
      if (!press) return;
      const { what, again, sets, puts, slips, strays, stops } = press;
      press = null;
      // What was let go out of sight is heard of only when the pointer comes back, and that can be anywhere.
      const isSeen = event.type === 'pointerup' && !stops();
      const isClick = isSeen && !strays;
      corners.last = null;
      if (isClick) clicked(event);
      if (puts) {
        // Or it is the second press of a double click on the button that has lifted it.
        if (!isSeen || (again && waiting?.lifted)) waitOn();
        else if (again && !slips) drop();
        else put(event);
      } else if (sets && isClick && line().isNothing()) {
        mouse = event.pointerType === 'mouse' ? event : null;
        wait(event.pointerType, what);
      } else line().end(event);
    },

    /** A finger was let go before it has begun anything. */
    tap(event: PointerEvent, ...what: What): void {
      const again = isAgain(event);
      if (!waiting) corners.giveUp?.();
      clicked(event);
      if (waiting && !again) {
        line().move(event);
        put(event);
      } else if (waiting) {
        if (!waiting.lifted) drop();
      } else if (!again && line().waits(...what)) {
        line().begin(event, ...what);
        mouse = null;
        wait(event.pointerType, what);
      } else line().tap?.(event, ...what);
    },

    drop(event?: PointerEvent): void {
      const was = press;
      press = null;
      if (!was) return;
      if (!was.puts) line().drop();
      // Escape, or another finger has come and the two of them move the page.
      else if (!event || (event.type === 'pointerdown' && event.pointerType === 'touch')) giveUp();
      else waitOn();
    },

    hover(event: PointerEvent): void {
      if (!waiting || press || event.pointerType === 'touch' || event.buttons !== 0) return;
      if (event.pointerType === 'mouse') mouse = event;
      line().move(event);
    },
    /** Not every browser says that the mouse is somewhere else on the page now. */
    scrolled(): void {
      if (waiting && !press && mouse) line().move(mouse);
    },

    /** From here on it goes along with what hovers, `by` the kind of pointer that has pressed the button. Pressed once more, the button gives that up. */
    lift(by: string, click: MouseEvent, ...what: What): void {
      const isLifted = waiting?.lifted;
      corners.giveUp?.();
      if (isLifted) return;
      clicked(click);
      [mouse, lifting] = [null, click];
      wait(by, what, true);
    },

    /** As long as something waits, every press on the page is told here as well. */
    hearPress(event: PointerEvent): void {
      if (event.pointerType === 'touch' && hands.isSecond(event)) giveUp();
    },
    /** Whether the key was for this alone, and nobody else is to hear of it. Redo brings back what it always does. */
    hearKey(event: KeyboardEvent): boolean {
      if (!waiting || belongsToField(event) || belongsToInputMethod(event)) return false;
      const asked = event.key === 'Escape' ? 'undo' : historyShortcut(event);
      if (asked) giveUp();
      return asked === 'undo';
    },
    /** Whoever presses something else means that. But a corner can be further away than the window shows, and for that there is the zoom. */
    hearClick(event: MouseEvent): void {
      const on = event.target as Element;
      if (event !== lifting && on.closest('button, a, label, input, select, summary') && !on.closest('[data-zoom]')) giveUp();
    },
    /** What is chosen or typed meanwhile may come from anywhere on the page. */
    check(): void {
      if (waiting && !press && !line().waits(...waiting.what)) giveUp();
    },
  };
}

const corners: Corners = { giveUp: null, last: null };

/**
 * Whether it is pressed where an area scrolls, which is no place on the page. These sizes are told in whole pixels, and a
 * page can end in the middle of one. So they are looked at only where there is a scrollbar.
 */
export function isOnScrollbar(area: Element, { clientX, clientY }: Pick<MouseEvent, 'clientX' | 'clientY'>): boolean {
  const { clientLeft, clientTop, clientWidth, clientHeight, offsetWidth, offsetHeight } = area as HTMLElement;
  const { left, top } = area.getBoundingClientRect();
  return (offsetWidth > clientWidth && clientX - left - clientLeft >= clientWidth)
    || (offsetHeight > clientHeight && clientY - top - clientTop >= clientHeight);
}

/**
 * What `useOnePointer` is for a drag, for a drag and for two clicks: see `twoClicks`. Gives what has to be done when
 * something is pressed, and when something is lifted with a button.
 */
export function useTwoClicks<What extends unknown[] = []>({ onWait, ...own }: TwoClicks<What>, options?: Options) {
  /** What can be drawn on, where the corner is. */
  const canvas = useRef<Element>(null);
  const stop = useRef<() => void>(undefined);

  const listen = () => {
    const heard = new AbortController();
    const { signal } = heard;
    const stops = [
      onWindow('pointermove', clicks.hover),
      onWindow('scroll', clicks.scrolled),
      onWindow('pointerdown', clicks.hearPress),
      onWindow('keydown', (event) => {
        // What the page does with a key, it does when nothing waits any more.
        if (!flushSync(() => clicks.hearKey(event))) return;
        event.preventDefault();
        event.stopPropagation();
      }),
    ];
    // Only once the page has done what is asked of it. What the button does is no longer the same when nothing waits.
    window.addEventListener('click', clicks.hearClick, { signal });
    window.addEventListener('pointerdown', pressBeside, { signal });
    // The browser takes the page as it is the moment this event is over.
    window.addEventListener('beforeprint', () => flushSync(clicks.giveUp), { signal });
    stop.current = () => {
      heard.abort();
      for (const each of stops) each();
      stop.current = undefined;
    };
  };
  const line = useEffectEvent((): TwoClicks<What> => ({
    ...own,
    onWait(by) {
      if (!by) stop.current?.();
      else if (!stop.current) listen();
      onWait(by);
    },
  }));
  const [clicks] = useState(() => twoClicks(glass, corners, line));

  const take = useOnePointer<[isBeside: boolean, ...What]>({
    finger: (event, isBeside, ...what) => {
      if (isBeside) return 'rests';
      if (own.finger) return own.finger(event, ...what);
      return !own.rests ? 'draws' : own.rests(...what) ? 'rests' : 'holds';
    },
    begin(event, isBeside, ...what) {
      if (clicks.isWaiting()) endPress();
      clicks.begin(event, isBeside, ...what);
    },
    move: clicks.move,
    end: clicks.end,
    drop: clicks.drop,
    tap(event, _, ...what) {
      if (clicks.isWaiting()) endPress();
      clicks.tap(event, ...what);
    },
  }, options);

  /** A drag can go beyond the edge, and ends at the edge then. So does this, if that is in sight. */
  const pressBeside = useEffectEvent((event: PointerEvent) => {
    const [area, drawn] = [event.target as Element, canvas.current];
    if (!drawn || area === drawn || area === document.documentElement || !area.contains(drawn) || isOnScrollbar(area, event)) return;
    const { top, bottom } = drawn.getBoundingClientRect();
    if (bottom > 0 && top < window.innerHeight) take({ nativeEvent: event, currentTarget: drawn }, true, ...([] as unknown as What));
  });

  useLayoutEffect(() => clicks.check());
  useLayoutEffect(() => clicks.giveUp, []);

  return {
    press(event: ReactPointerEvent, ...what: What): void {
      if (event.target === event.currentTarget && isOnScrollbar(event.currentTarget, event.nativeEvent)) return;
      if (!clicks.isWaiting()) canvas.current = event.currentTarget;
      take(event, false, ...what);
    },
    lift({ nativeEvent: click }: { nativeEvent: MouseEvent }, ...what: What): void {
      canvas.current = null;
      clicks.lift(glass.lastType(), click, ...what);
    },
  };
}
