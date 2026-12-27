type Spot = { x: number; y: number };
type Kind = 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel';
type News = { type: Kind; made: number; places: Spot[] };
type Moment = { timeStamp: number; pageX: number; pageY: number; clientX: number; clientY: number };
export type Heard = Moment & { type: Kind; pointerId: number; getCoalescedEvents?: () => Moment[] };
type Letter = { at: number; read: () => void; isMove: boolean };

interface Options {
  /** How far the page is scrolled at first, and how far it goes. */
  start?: number;
  end?: number;
  /** For how long the page does something else once it has heard of a touch, in milliseconds. */
  busy?: () => number;
  /** Older ones say nothing of the moves that a busy page has missed. */
  isOlder?: boolean;
}

/**
 * Safari on an iPhone or an iPad, as far as it matters for a page that is scrolled by a script while fingers are on it. One
 * side shows the page and knows where the fingers are, and another one runs the scripts. They write to each other, and the
 * letters arrive in their order. All this, and the times, are as they were measured on an iPad with iPadOS 27.3.
 */
export function safariGlass(random: () => number, hear: (event: Heard) => void, { start = 2000, end = 6000, busy = () => 0, isOlder = false }: Options = {}) {
  let now = 0;
  const found: Letter[] = [];
  const toPage: Letter[] = [];
  const toGlass: Letter[] = [];
  const send = (to: Letter[], [least, most]: [number, number], read: () => void, isMove = false): void => {
    to.push({ at: Math.max(now + least + random() * (most - least), to.at(-1)?.at ?? 0), read, isMove });
  };
  const isThere = (letter: Letter | undefined): letter is Letter => letter !== undefined && letter.at <= now;

  /** Where the page has been on the glass, one place after the other. */
  const shown = [start];
  /** Where the scripts take it to be, and what they have asked for since the last frame. */
  let scrollY = start;
  let asked: number | null = null;
  let acts: (() => void)[] = [];
  /** A frame is on its way to the glass. The next one comes only after that. */
  let waits = false;
  let isDue = false;
  let busyUntil = 0;
  let missed: News[] = [];

  const drawFrame = (): void => {
    if (acts.length === 0 && asked === null) return;
    const all = acts;
    acts = [];
    for (const act of all) act();
    const goal = asked;
    asked = null;
    waits = true;
    send(toGlass, [7, 40], () => {
      if (goal !== null) shown.push(goal);
      const stands = shown.at(-1)!;
      isDue = true;
      send(toPage, [3, 20], () => {
        // What was asked for meanwhile is lost.
        scrollY = stands;
        asked = null;
      });
    });
  };

  const tell = (news: News): void => {
    missed.push(news);
    if (news.type === 'pointermove' && toPage[0]?.isMove && isThere(toPage[0])) return;
    const all = missed;
    missed = [];
    news.places.forEach((_, index) => {
      const momentOf = ({ made, places }: News): Moment => {
        const { x, y } = places[index]!;
        return { timeStamp: made, pageX: x, pageY: y, clientX: x, clientY: y - scrollY };
      };
      // The page hears of the fingers one after the other, and of one of them only it hears all that it has missed.
      const getCoalescedEvents = () => (news.type !== 'pointermove' ? [] : index === 0 ? all.map(momentOf) : [momentOf(news)]);
      hear({ type: news.type, pointerId: index + 1, ...momentOf(news), ...(!isOlder && { getCoalescedEvents }) });
    });
    busyUntil = now + busy();
  };

  const tick = (): void => {
    now++;
    while (isThere(found[0])) found.shift()!.read();
    while (isThere(toGlass[0])) toGlass.shift()!.read();
    const isRefreshed = now % 17 === 0;
    if (isRefreshed && isDue) {
      isDue = false;
      send(toPage, [1, 1], () => {
        waits = false;
        drawFrame();
      });
    }
    if (now < busyUntil) return;
    if (isRefreshed && !waits) drawFrame();
    while (now >= busyUntil && isThere(toPage[0])) toPage.shift()!.read();
  };

  return {
    shown,
    /** What the scripts find there. */
    globals: {
      window: {
        GestureEvent: class {},
        scrollX: 0,
        get scrollY() {
          return scrollY;
        },
        scrollTo({ top }: { top: number }): void {
          asked = scrollY = Math.min(Math.max(0, Math.trunc(top)), end);
        },
      },
      requestAnimationFrame: (act: () => void) => acts.push(act),
      cancelAnimationFrame: () => void (acts = []),
      performance: { now: () => now },
    },
    /** What the fingers do, and where on the glass. It takes a moment to find out where in the document that is. */
    touch(type: Kind, ...spots: Spot[]): void {
      const made = now;
      send(found, [1, 16], () => {
        const places = spots.map(({ x, y }) => ({ x, y: y + shown.at(-1)! }));
        send(toPage, [1, 4], () => tell({ type, made, places }), type === 'pointermove');
      });
    },
    wait(time: number): void {
      for (const until = now + time; now < until;) tick();
    },
  };
}
