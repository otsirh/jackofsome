type Spot = { x: number; y: number };
type Moment = Pick<PointerEvent, 'pageX' | 'pageY' | 'timeStamp'>;
type Heard = Moment & Pick<PointerEvent, 'type' | 'pointerId' | 'clientX' | 'clientY'> & {
  /** Older ones of Safari do not have it. */
  getCoalescedEvents?: () => Moment[];
};

/** Where a finger was in the window, and when. */
interface Point extends Spot {
  time: number;
  /** It had not been heard of for a while. */
  rested?: boolean;
}

interface Finger {
  /** Its places that are sure, and those that were heard of while the page was on its way. */
  way: Point[];
  unsure: Point[];
  heard: number;
  /** It has left the glass, and counts only until the page is where the two have taken it. */
  gone: boolean;
}

/** A finger that moves is heard of in every frame. If nothing came for so long, in milliseconds, it has rested until a frame ago. */
const RESTED = 50;
const FRAME = 20;
/** A finger that goes evenly is still off by so much, in pixels. */
const TREMBLING = 2;
/** So much odder one of two ways has to be than the other, to leave no doubt. */
const CLEAR = 9;
/** What was there before the page was scrolled, by some of these, in milliseconds, saw nothing of it. */
const BEFORE = 5;

const NOTHING: Spot = { x: 0, y: 0 };
const plus = (one: Spot, other: Spot, times = 1): Spot => ({ x: one.x + other.x * times, y: one.y + other.y * times });
const minus = (one: Spot, other: Spot): Spot => plus(one, other, -1);
const lengthOf = ({ x, y }: Spot): number => Math.hypot(x, y);

/** How odd a way is for a finger: by how much it went elsewhere, each time, than its speed before had led to expect. */
function oddnessOf(way: Point[]): number {
  let speed = NOTHING;
  let odd = 0;
  way.slice(1).forEach((point, index) => {
    const last = way[index]!;
    const time = point.rested ? FRAME : Math.max(1, point.time - last.time);
    const expected = point.rested ? NOTHING : plus(NOTHING, speed, time);
    const went = minus(point, last);
    // Nobody wonders if it loses half of its speed from one time to the next.
    odd += lengthOf(minus(went, expected)) ** 2 / (TREMBLING ** 2 + (lengthOf(expected) / 2) ** 2);
    speed = plus(NOTHING, went, 1 / time);
  });
  return odd;
}

/**
 * Two fingers that came together. Nothing is drawn until both have left, and the page goes along with them: the same place
 * of it stays between the two. Chromium does that by itself only if neither of them had moved before the other was there,
 * and Safari only once they go apart. Then they take both from the page (`pointercancel`).
 *
 * On an iPhone, one side of Safari shows the page and knows where the fingers are, and another one runs this. It is told of
 * a place in the document, and takes off how far the page is scrolled. But when a script scrolls it, that is on the glass
 * only some time after the next frame, and until then a finger seems to have gone wherever the page went. Whoever goes by
 * that scrolls further and further, and back again. The frame after that one comes only once the page is there, so what is
 * heard from then on is sure. In what was heard before, there may be a jump, by just as much as the page has gone. It is
 * taken to be where a finger has gone most evenly without it. The page is scrolled in every other frame, so that there is
 * always something sure to go by, and the jump is larger than what a finger does from one time to the next.
 */
export function twoFingers(movesPage: boolean) {
  const fingers = new Map<number, Finger>();
  /** The place of the document that stays between them. */
  let place = NOTHING;
  /** Where the page stands on the glass, and where it is on its way to, if it is, and since when. */
  let stands = NOTHING;
  let next: Point | null = null;
  let frame = 0;

  const middle = (): Spot => [...fingers.values()].reduce((sum, { way }) => plus(sum, way.at(-1)!, 1 / fingers.size), NOTHING);

  const forget = (): void => {
    cancelAnimationFrame(frame);
    frame = 0;
    next = null;
    fingers.clear();
  };

  /** The page is there. Since when, a finger tells. */
  const arrive = (): void => {
    const { time: asked, ...spot } = next!;
    const shift = minus(spot, stands);
    const all = [...fingers.values()];
    const ifSince = (start: number) => (point: Point): Point => (point.time < start ? point : { ...point, ...minus(point, shift) });
    // When the page was busy, Safari has all places of one finger, and only the last one of the other.
    const [{ way, unsure }] = all.sort((one, other) => other.unsure.length - one.unsure.length || other.way.length - one.way.length) as [Finger];
    const starts = [...unsure.map(({ time }) => time), Infinity];
    const odd = starts.map((start) =>
      oddnessOf([...way.slice(-2), ...unsure.map(ifSince(start))]) + (Math.max(0, asked - start) / BEFORE) ** 2);
    const least = (from: number, to?: number): number => Math.min(...odd.slice(from, to));
    const since = starts[odd.indexOf(least(0))]!;
    // Somebody can also stop at once. What is not clear is passed over, as long as there is more to come.
    const isClear = (_: Point, index: number): boolean => Math.abs(least(0, index + 1) - least(index + 1)) > CLEAR;
    const until = all.every(({ gone }) => gone) ? Infinity : (unsure.findLast(isClear)?.time ?? -Infinity);
    for (const finger of all) {
      finger.way.push(...finger.unsure.splice(0).filter(({ time }) => time <= until).map(ifSince(since)));
    }
    stands = spot;
    next = null;
  };

  const follow = (): void => {
    frame = 0;
    if (next) {
      arrive();
      frame = requestAnimationFrame(follow);
      return;
    }
    const goal = minus(place, middle());
    // Safari leaves out a part of a pixel.
    window.scrollTo({ left: Math.round(goal.x), top: Math.round(goal.y), behavior: 'instant' });
    const before = fingers.size;
    for (const [id, { gone }] of fingers) if (gone) fingers.delete(id);
    if (fingers.size === 0) return;
    if (fingers.size < before) place = plus(goal, middle());
    // Beyond its end the page does not go.
    const { scrollX: x, scrollY: y } = window;
    if ('GestureEvent' in window && (x !== stands.x || y !== stands.y)) {
      next = { x, y, time: performance.now() };
      frame = requestAnimationFrame(follow);
    }
  };

  return {
    /** Whether any of them is still on the glass. */
    areThere: (): boolean => [...fingers.values()].some(({ gone }) => !gone),

    /** The first one is there already, and the second one comes down beside it. */
    begin(first: Spot & { id: number }, { pointerId, clientX, clientY, timeStamp: time }: Heard): void {
      forget();
      stands = { x: window.scrollX, y: window.scrollY };
      for (const { id, x, y } of [first, { id: pointerId, x: clientX, y: clientY }]) {
        fingers.set(id, { way: [{ x, y, time }], unsure: [], heard: time, gone: false });
      }
      place = plus(stands, middle());
    },

    hear(event: Heard): void {
      const finger = fingers.get(event.pointerId);
      if (!finger) return;
      // The browser goes on from here.
      if (event.type === 'pointercancel') return forget();
      finger.gone = event.type === 'pointerup';
      if ('GestureEvent' in window) {
        const moments = event.getCoalescedEvents?.() ?? [];
        for (const { pageX, pageY, timeStamp: time } of moments.length > 0 ? moments : [event]) {
          const spot = minus({ x: pageX, y: pageY }, stands);
          (next ? finger.unsure : finger.way).push({ ...spot, time, rested: time - finger.heard > RESTED });
          finger.heard = time;
        }
      } else finger.way.push({ x: event.clientX, y: event.clientY, time: event.timeStamp });
      if (movesPage) frame ||= requestAnimationFrame(follow);
    },

    /** They are a palm, or they have left and the page was not told. */
    forget,
  };
}
