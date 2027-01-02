import { useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { isPressByHand } from './atWork.ts';
import { later } from './later.ts';
import { AFTER_FINGER, fingersOn, type Pressed } from './lifted.ts';
import { onWindow } from './onWindow.ts';
import { takeHold } from './takeHold.ts';
import { twoFingers } from './twoFingers.ts';

/** For so long after a pen was last near the glass, in milliseconds, a touch may still be the hand that holds it. */
const PEN_AT_HAND = 2000;
/**
 * A finger that has gone this far, in pixels, is drawing, and what was to be a tap is none any more. Before that, a second
 * one beside it means that the two move the page.
 */
export const DRAWING = 10;
/** And so it does within this time, in milliseconds, whatever the first one has drawn by then. Nobody puts two down at once. */
const TOGETHER = 300;
/** Where a finger scrolls the page, it has to rest for so long before it begins anything, in milliseconds. */
const REST = 300;
/** One that has gone this far before that, in pixels, scrolls. */
const SCROLLING = 5;
/**
 * A page that has not been scrolled for so long has come to rest, in milliseconds. If there has been no frame since, it may
 * only be `busy`, and glides by leaps. But a finger that comes later than that is not there to stop it.
 */
const AT_REST = { idle: 150, busy: 500 };

const POINTERS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;
/** When a finger leaves the glass, also one that the browser has taken from the page to scroll it. */
const LEAVES = ['touchend', 'touchcancel'] as const;

export interface Options {
  /** Two fingers move the page there and make it larger, also once the first one draws. `touch-action` has to let them. */
  zooms?: boolean;
}

/** What one finger does where it comes down. A pen and a mouse begin at once, wherever that is. */
export type Finger =
  /** It draws at once, and by `touch-action` it never scrolls the page. */
  | 'draws'
  /** It scrolls the page there, but takes hold of something at once, and the page stays where it is. */
  | 'holds'
  /** It scrolls the page, unless it rests for a moment. Only then it begins. */
  | 'rests'
  /** It scrolls the page, unless it is let go where it came down. */
  | 'taps';

type Step = 'move' | 'end' | 'drop' | 'tap';
type Heard = Pick<PointerEvent, 'type' | 'target' | 'pointerId' | 'pointerType' | 'isPrimary' | 'button' | 'buttons' | 'clientX' | 'clientY' | 'pageX' | 'pageY' | 'timeStamp' | 'composedPath'> & {
  /** Older ones of Safari do not have it. */
  getCoalescedEvents?: () => Pick<PointerEvent, 'clientX' | 'clientY' | 'pageX' | 'pageY' | 'timeStamp'>[];
};
type Spot = { x: number; y: number };

/** When something was last scrolled, how many times without coming to rest, and whether there was a frame since in which it stood still. */
type Scrolling = { last: number; times: number; stood: boolean };
const NEVER: Scrolling = { last: -Infinity, times: 0, stood: true };
/** What was scrolled only once or twice was put somewhere else, and does not glide. */
const GLIDES = 3;

/** All that takes along what is under a pointer when it scrolls. What lies beside it does not, as a text box that somebody types in. */
export const areasUnder = (press: Heard): EventTarget[] =>
  // Chromium moves a page that has been made larger only under the glass, and the window hears nothing of that.
  [...press.composedPath(), window.visualViewport!];

/** Knows what else was going on when something is pressed. */
export function watchGlass() {
  let kind = 'mouse';
  let pen = -Infinity;
  /** The fingers on the glass, wherever on the page, and when the first of them came down. */
  const fingers = new Map<number, Pressed>();
  let finger = -Infinity;
  /** Safari counts one that it has kept from the page as still there, and calls the next one the second. */
  const isFirst = ({ isPrimary, pointerId }: Heard): boolean => isPrimary || [...fingers.keys()].every((other) => other === pointerId);
  /** The page, and the parts of it that scroll by themselves. */
  const scrolled = new WeakMap<EventTarget, Scrolling>();
  return {
    /** Also of a pen that is still in the air, that has its button pressed or that is turned around to erase. Those draw nothing. */
    hear(event: Heard): void {
      const { type, pointerType, pointerId, target, timeStamp } = event;
      kind = pointerType;
      if (pointerType === 'pen') pen = timeStamp;
      if (pointerType !== 'touch') return;
      if (type === 'pointerup') fingers.delete(pointerId);
      if (type !== 'pointerdown') return;
      if (isFirst(event)) {
        fingers.clear();
        finger = timeStamp;
      }
      fingers.set(pointerId, { pointerType, target });
    },
    /** Safari has the same numbers for its touches and its pointers. Elsewhere the last one that leaves is enough to know. */
    hearLeave({ touches, changedTouches }: Pick<TouchEvent, 'touches' | 'changedTouches'>): void {
      for (const { identifier } of changedTouches) fingers.delete(identifier);
      if (touches.length === 0) fingers.clear();
    },
    hearAfterFinger: ({ target }: Pick<Event, 'target'>): void => fingersOn(target, fingers).forEach((pointer) => fingers.delete(pointer)),
    hearScroll({ target, timeStamp }: Pick<Event, 'target' | 'timeStamp'>): void {
      const { last, times, stood } = scrolled.get(target!) ?? NEVER;
      const now = { last: timeStamp, times: stood && timeStamp - last > AT_REST.idle ? 1 : times + 1, stood: false };
      scrolled.set(target!, now);
      // The first of them belongs to the frame that this comes with. In the next one it would be heard of again before that.
      requestAnimationFrame(() => requestAnimationFrame(() => (now.stood = true)));
    },
    /** What the person points with. Not every browser says that of a click. */
    lastType: (): string => kind,
    /** That goes by the time and not by whether the pen has left: the page is not always told, and a finger must never be shut out for good. */
    isPenAtHand: ({ timeStamp }: Heard): boolean => timeStamp - pen < PEN_AT_HAND,
    /** Whether it is the only one of its kind that is down, whatever the browser says. The page has to have heard of the press already. */
    isFirst,
    /** Whether it is the second of two fingers that belong together. A thumb that holds the phone has been there for longer. */
    isSecond: (press: Heard): boolean => !isFirst(press) && press.timeStamp - finger < TOGETHER,
    /** Whether what is pressed glides away under the finger. A busy page may have scrolled on by the time that it hears of the press. */
    isGliding: (areas: EventTarget[], press: number): boolean => areas.some((area) => {
      const { last, times, stood } = scrolled.get(area) ?? NEVER;
      return times >= GLIDES && press - last <= (stood ? AT_REST.idle : AT_REST.busy);
    }),
    /** Whether it has glided on since the press. */
    hasGlided: (areas: EventTarget[], press: number): boolean => areas.some((area) => {
      const { last, times } = scrolled.get(area) ?? NEVER;
      return times >= GLIDES && last > press;
    }),
  };
}

/**
 * Whom a line belongs to when several pointers are on the glass, such as a pen and the hand that holds it: to the one
 * that began it. Nobody else adds to it or ends it.
 *
 * A pen and a mouse go before a touch, which may be the palm. When they come, what the touch has begun is dropped, and
 * as long as a pen is at hand no touch begins anything.
 *
 * Apart from the hook, so that it can be tested without a page.
 */
export function onePointer(glass: ReturnType<typeof watchGlass>, { zooms = false }: Options = {}) {
  /**
   * The pointer that draws, when and where it came down, and where it was last. A finger that has to rest first has not
   * `begun`. `seen` is what was seen of the page when another finger joined it.
   */
  let holder: (Spot & { id: number; type: string; since: number; areas: EventTarget[]; last: Spot; finger: Finger; begun: boolean; draws: boolean; seen?: string }) | null = null;
  /** Two fingers that came together. Nothing is drawn until both have left. */
  const pair = twoFingers(zooms);

  /** Whether the page was too busy to say before the press that it glides, and the finger came to stop it. */
  const hasGlided = () => glass.hasGlided(holder!.areas, holder!.since);

  const letGo = (...steps: Step[]): Step[] => {
    const own: Step[] = holder!.begun ? steps : steps.includes('end') && !hasGlided() ? ['tap'] : [];
    holder = null;
    return own;
  };

  return {
    /**
     * What an event means for the line that is being drawn, step by step. It is asked about every event on the page, also
     * beside the canvas, for as long as there is a pointer that `isHolding`.
     */
    hear(event: Heard): Step[] {
      const press = event.type === 'pointerdown';
      if (pair.areThere()) {
        // The same goes for the two as for one finger below.
        if (event.pointerType === 'pen' || (press && glass.isFirst(event))) pair.forget();
        else pair.hear(event);
        return [];
      }
      if (!holder) return [];
      if (!press && event.pointerId === holder.id) {
        // Chromium does not always say so when it takes the fingers for making the page larger. But then the page moves.
        if (event.type === 'pointercancel' || (holder.seen && holder.seen !== seenOfPage())) return letGo('drop');
        const { clientX: x, clientY: y } = event;
        const gone = Math.hypot(x - holder.x, y - holder.y);
        if (holder.begun ? holder.finger === 'taps' && gone > DRAWING : gone >= SCROLLING) return letGo('drop');
        // On a busy phone, a quick stroke can be over before the page has heard of a single move.
        if (event.type === 'pointerup') return x === holder.last.x && y === holder.last.y ? letGo('end') : letGo('move', 'end');
        // With nothing pressed, it was let go where the page could not see it, over another window for one.
        if (event.buttons === 0) return letGo('end');
        if (!holder.begun) return [];
        holder.draws ||= gone > DRAWING;
        holder.last = { x, y };
        return ['move'];
      }
      // If it is the first of its kind on the glass, the one before has left, and the page was not told.
      if (press && event.pointerType === holder.type && glass.isFirst(event)) return letGo('drop');
      if (holder.type !== 'touch') return [];
      if (event.pointerType === 'pen' || (press && event.pointerType === 'mouse')) return letGo('drop');
      if (!press || (holder.begun && !zooms)) return [];
      // What comes that late may be the palm, and the line goes on beside it.
      if (holder.draws && event.timeStamp - holder.since > TOGETHER) {
        holder.seen ??= seenOfPage();
        return [];
      }
      pair.begin({ id: holder.id, ...holder.last }, event);
      return letGo('drop');
    },

    /**
     * Whether a press on the canvas is taken, and `finger` is what one does there. `hear` has to know of the press already.
     * One that has to rest begins its line only once it has `rested`, and no other finger may be on the glass by then.
     */
    takes(press: Heard, finger: Finger = 'draws'): boolean {
      const { pointerId: id, pointerType: type, timeStamp: since, clientX: x, clientY: y } = press;
      if (holder || pair.areThere() || press.button !== 0) return false;
      const isTouch = type === 'touch';
      const areas = areasUnder(press);
      if (isTouch) {
        if (glass.isPenAtHand(press) || (finger === 'rests' ? !glass.isFirst(press) : zooms && glass.isSecond(press))) return false;
        // Where a page can be scrolled, people stop it with a finger, and mean nothing of what lies under it.
        if (finger !== 'draws' && glass.isGliding(areas, since)) return false;
      }
      // A pen and a mouse take hold at once everywhere. And under a pen, the page would scroll away as well.
      const does = isTouch || finger === 'draws' ? finger : 'holds';
      holder = { id, type, since, areas, x, y, last: { x, y }, finger: does, begun: does !== 'rests', draws: false };
      return true;
    },

    /** The time is up. Whether there is a finger that has rested for as long, and begins its line now. */
    rested(): boolean {
      if (!holder || holder.begun) return false;
      if (hasGlided()) {
        holder = null;
        return false;
      }
      return (holder.begun = true);
    },

    /**
     * Whether a finger had rested before it went, when this is the first that the page hears of it. A busy page may hear of
     * that before its own timers come. So this goes by when it happened on the glass: a move that is heard late knows of all
     * the places in between.
     */
    hadRested(event: Heard): boolean {
      if (holder?.begun !== false || event.type !== 'pointermove' || event.pointerId !== holder.id) return false;
      const { x, y, since } = holder;
      const first = event.getCoalescedEvents?.().find((place) => Math.hypot(place.clientX - x, place.clientY - y) >= SCROLLING);
      return first !== undefined && first.timeStamp - since >= REST;
    },

    /** Whether there is a pointer that draws, a finger that may still begin to, or two that move the page. */
    isHolding: () => holder !== null || pair.areThere(),
    isDrawing: () => holder?.begun === true,
    /**
     * Whether the browser is to do nothing of its own with the moves of what is in hand. The page would scroll away under
     * it, or glide. But where a finger only draws, a second one can still come to make the page larger.
     */
    holdsPage: () => holder?.begun === true && (holder.finger === 'draws' ? glidesAnyway() && !holder.seen : holder.finger !== 'taps'),

    /** Whether there was a line to give up. Its pointer may still be down, and nothing comes of that any more. */
    giveUp(): boolean {
      if (!holder?.begun) return false;
      holder = null;
      return true;
    },
    /** The canvas has gone, and what comes after it is not to be scrolled. */
    leave: () => pair.forget(),
  };
}

/** The same for all that can be drawn on. */
export const glass = watchGlass();

/**
 * Whether the browser sets off to glide as soon as a finger is lifted in motion, also where it lets nothing scroll. Chromium
 * does, except on a Mac. The next tap only stops that and presses nothing, on Windows even many seconds later: whoever had
 * signed with a quick finger tapped "Place signature" in vain (seen in Chromium and Edge 158). After moves that a page
 * has held back it does not set off. No other browser is known to do that, and Safari would not make the page larger
 * with a second finger any more.
 */
const glidesAnyway = (): boolean => 'InputDeviceCapabilities' in window;

const holdBack = (event: TouchEvent): void => {
  if (event.cancelable) event.preventDefault();
};

/** Which part of the page is seen, and how large. */
function seenOfPage(): string {
  const { scale, pageLeft, pageTop } = window.visualViewport!;
  return [scale, pageLeft, pageTop].join();
}

export interface Line<What extends unknown[]> {
  /** Whether a finger scrolls the page there, so that it has to rest for a moment before it begins this. */
  rests?: (...what: What) => boolean;
  /** Or, if there is more to tell apart, what a finger does there. Without any of the two it draws. */
  finger?: (press: PointerEvent, ...what: What) => Finger;
  /** `what` is what was pressed, as it was given to the function that this hook returns. */
  begin: (event: PointerEvent, ...what: What) => void;
  /** Also comes for the place where the pointer lets go, if the page has not heard of it there before. */
  move: (event: PointerEvent) => void;
  /** The pointer has let go. */
  end: (event: PointerEvent) => void;
  /** It was the palm, a finger that moves the page, or it was given up with Escape: then there is no event. Nothing may be left of what it has begun. */
  drop: (event?: PointerEvent) => void;
  /** A finger was let go before it has rested, in the same place. */
  tap?: (event: PointerEvent, ...what: What) => void;
}

/** The pointer is still down, and nothing may come of its release: that is a click on whatever lies there. Nor does it take the focus there. */
export function endPress(): void {
  const next = new AbortController();
  const options = { capture: true, signal: next.signal };
  window.addEventListener('mousedown', (event) => event.preventDefault(), options);
  window.addEventListener('click', (click) => {
    if (!isPressByHand(click)) return;
    click.preventDefault();
    click.stopPropagation();
  }, options);
  window.addEventListener('pointerdown', () => next.abort(), options);
}

/**
 * For what is drawn or dragged by hand, a single pointer at a time: see `onePointer`. Gives what the canvas has to do on
 * `pointerdown`. Where one thing lies on another, such as a corner on its box, both may do this: the one on top hears of
 * the press first, and then it is taken.
 */
export function useOnePointer<What extends unknown[] = []>({ rests, finger, begin, ...steps }: Line<What>, options?: Options) {
  const [pointers] = useState(() => onePointer(glass, options));
  /** What was pressed, for a finger that is let go before it has begun anything. */
  const pressed = useRef<What>(undefined);
  /** What a finger that has to rest begins when it has, and the way to stop waiting for that. */
  const waiting = useRef<() => void>(undefined);
  const stopWaiting = useRef<() => void>(undefined);
  /** For as long as there is something in hand. There can be thousands of pages to draw on, and the others need not hear of each move. */
  const listening = useRef<(() => void)[]>([]);
  const stopListening = () => {
    for (const stop of listening.current.splice(0)) stop();
  };

  const start = useEffectEvent((canvas: Element, event: PointerEvent, what: What) => {
    takeHold();
    canvas.setPointerCapture(event.pointerId);
    begin(event, ...what);
  });
  const hear = useEffectEvent((event: PointerEvent) => {
    if (pointers.hadRested(event)) waiting.current!();
    for (const step of pointers.hear(event)) {
      // It was let go somewhere else. Firefox would still send the next click here, wherever it is made.
      if (step === 'end' && event.type !== 'pointerup') (event.target as Element).releasePointerCapture(event.pointerId);
      if (step === 'tap') steps.tap?.(event, ...pressed.current!);
      else steps[step](event);
    }
    if (!pointers.isHolding()) stopListening();
  });
  const giveUp = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !pointers.giveUp()) return;
    stopListening();
    // It is for this alone, and closes no dialog.
    event.preventDefault();
    event.stopPropagation();
    steps.drop();
    endPress();
  });
  // `useEffect` may stop listening only a moment after the canvas has gone.
  useLayoutEffect(() => {
    const stops = [
      ...POINTERS.map((type) => onWindow(type, glass.hear)),
      ...LEAVES.map((type) => onWindow(type, glass.hearLeave)),
      ...AFTER_FINGER.map((type) => onWindow(type, glass.hearAfterFinger)),
    ];
    stops.push(onWindow('scroll', glass.hearScroll));
    // It is told once for all of them, however often this is asked for, and may go on when they have gone.
    window.visualViewport!.addEventListener('scroll', glass.hearScroll);
    // Nothing comes of what touches the glass beside a line. A palm that is there only for a moment would press what is under it.
    stops.push(onWindow('touchend', (event) => pointers.isDrawing() && holdBack(event)));
    // And the page must not scroll away under a finger that draws. A browser settles when a touch begins whether its moves can
    // be held back, by who is listening then. A listener that is added once the finger has rested comes too late in Safari.
    // Nor is anything held back without need: from then on Safari does not make the page larger with a second finger either.
    if (rests || finger) stops.push(onWindow('touchmove', (event) => pointers.holdsPage() && holdBack(event)));
    return () => {
      stopListening();
      pointers.leave();
      for (const stop of stops) stop();
      stopWaiting.current?.();
    };
  }, []);

  return ({ nativeEvent: event, currentTarget: canvas }: Pick<ReactPointerEvent, 'nativeEvent' | 'currentTarget'>, ...what: What) => {
    const does = finger ? finger(event, ...what) : !rests ? 'draws' : rests(...what) ? 'rests' : 'holds';
    if (!pointers.takes(event, does)) return;
    pressed.current = what;
    // From the next press on, it is known before the canvas hears of it whether something has to be dropped for it.
    listening.current = [...POINTERS.map((type) => onWindow(type, hear)), onWindow('keydown', giveUp)];
    // The touch that belongs to this press comes after it, so this is in time for all its moves. If something listened
    // before that, the browser would ask the page at every scroll.
    if (pointers.holdsPage()) listening.current.push(onWindow('touchmove', (move) => pointers.holdsPage() && holdBack(move)));
    if (pointers.isDrawing()) return start(canvas, event, what);
    waiting.current = () => pointers.rested() && start(canvas, event, what);
    stopWaiting.current?.();
    stopWaiting.current = later(REST, waiting.current);
  };
}
