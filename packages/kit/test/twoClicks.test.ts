import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { watchGlass } from '../src/useOnePointer.ts';
import { isOnScrollbar, twoClicks, type Corners } from '../src/useTwoClicks.ts';

beforeEach(() => {
  vi.stubGlobal('window', { visualViewport: {} });
  vi.stubGlobal('document', { querySelector: () => null });
  vi.stubGlobal('requestAnimationFrame', () => 0);
});
afterEach(() => void vi.unstubAllGlobals());

/** What goes on around all the pages of a document: the time, the pointers on the glass, and what waits. */
function desk() {
  const glass = watchGlass();
  const corners: Corners = { giveUp: null, last: null };
  const desk = { glass, corners, time: 10_000, pass: (time: number) => void (desk.time += time) };
  return desk;
}

const at = (x: number, y: number) => `${x},${y}`;
type Own = { pointerId?: number; isPrimary?: boolean; buttons?: number };

/** One page to draw boxes on. What is on it, and what is seen of a box that is not there yet, is in what this returns. */
function page({ glass, corners, ...time } = desk(), clock: { time: number } = time) {
  const seen = { drawn: [] as string[], draft: null as string | null, waits: null as string | null, free: true };
  let from: [number, number] | null = null;
  let to: [number, number] | null = null;
  const show = () => (seen.draft = from && to && `${at(...from)} to ${at(...to)}`);
  const clicks = twoClicks<[on?: string]>(glass, corners, () => ({
    waits: (on) => !on && seen.free,
    isNothing: () => !from || !to || Math.hypot(to[0] - from[0], to[1] - from[1]) < 5,
    onWait: (by) => {
      seen.waits = by;
      // Only the mark is left, until something hovers again.
      if (by) to = null;
      show();
    },
    begin: ({ clientX, clientY }, on) => {
      [from, to] = [[clientX, clientY], null];
      if (on) seen.drawn.push(`takes ${on}`);
      show();
    },
    move: ({ clientX, clientY }) => {
      to = [clientX, clientY];
      show();
    },
    end: () => {
      const isSomething = from && to && Math.hypot(to[0] - from[0], to[1] - from[1]) >= 5;
      if (isSomething) seen.drawn.push(seen.draft!);
      from = to = null;
      show();
    },
    drop: () => {
      from = to = null;
      show();
    },
    tap: () => void seen.drawn.push('tapped'),
  }));

  const pointer = (pointerType: string, { pointerId = 1, isPrimary = true }: Own = {}) => {
    let last: [number, number] = [0, 0];
    const event = (type: string, place = last, buttons = 0) => {
      last = place;
      const [clientX, clientY] = place;
      const heard = {
        type, pointerType, pointerId, isPrimary, buttons, clientX, clientY, target: null, timeStamp: clock.time, composedPath: () => [glass],
      } as unknown as PointerEvent;
      glass.hear(heard);
      return heard;
    };
    return {
      hover: (x: number, y: number) => clicks.hover(event('pointermove', [x, y])),
      down(x: number, y: number, on?: string) {
        const press = event('pointerdown', [x, y], 1);
        clicks.hearPress(press);
        clicks.begin(press, false, on);
      },
      /** Beside the page, in the same window. */
      downBeside: (x: number, y: number) => clicks.begin(event('pointerdown', [x, y], 1), true),
      /** It comes to the glass, and no page is to take it. */
      touch: (x: number, y: number) => clicks.hearPress(event('pointerdown', [x, y], 1)),
      move: (x: number, y: number) => clicks.move(event('pointermove', [x, y], 1)),
      up: () => clicks.end(event('pointerup')),
      /** Where the page does not see it. It hears of that when the pointer comes back. */
      upUnseen: () => clicks.end(event('pointermove')),
      cancel: () => clicks.drop(event('pointercancel')),
      /** A quick finger on a page that can be scrolled. The page hears of it only when it has left. */
      tap(x: number, y: number, on?: string) {
        event('pointerdown', [x, y], 1);
        clock.time += 50;
        clicks.tap(event('pointerup'), on);
      },
      /** Pressed and let go in the same place. `slip` is how far it moves meanwhile. */
      click(x: number, y: number, slip = 0) {
        this.down(x, y);
        clock.time += 80;
        if (slip) this.move(x + slip, y);
        this.up();
      },
    };
  };
  const key = (name: string, { ctrl = false, shift = false, field = false, composing = false } = {}) => clicks.hearKey({
    key: name, code: '', ctrlKey: ctrl, metaKey: false, shiftKey: shift, altKey: false, isComposing: composing, keyCode: 0,
    target: { tagName: field ? 'TEXTAREA' : 'BODY' },
  } as unknown as KeyboardEvent);
  const pressButton = (zooms = false) => clicks.hearClick({
    target: { closest: (selector: string) => (selector === '[data-zoom]' ? (zooms ? {} : null) : {}) },
  } as unknown as MouseEvent);
  /** A button lifts what lies at 0,0. */
  const lift = () => {
    from = [0, 0];
    const click = { target: { closest: () => ({}) }, clientX: 0, clientY: 0, timeStamp: clock.time } as unknown as MouseEvent;
    clicks.lift('mouse', click);
    return click;
  };
  return {
    clicks, seen, clock, key, pressButton, lift, mouse: pointer('mouse'), pen: pointer('pen'), finger: pointer('touch'),
    second: pointer('touch', { pointerId: 2, isPrimary: false }),
    /** Long enough that what comes next is no double click. */
    rest: () => void (clock.time += 1000),
  };
}
type Page = ReturnType<typeof page>;

const NOTHING = { drawn: [], draft: null, waits: null };

test('two clicks draw what a drag from the one to the other draws', () => {
  const dragged = page();
  dragged.mouse.down(100, 100);
  dragged.mouse.move(150, 120);
  dragged.mouse.move(200, 180);
  dragged.mouse.up();
  expect(dragged.seen).toMatchObject({ drawn: ['100,100 to 200,180'], draft: null, waits: null });

  const { mouse, seen, rest } = page();
  mouse.click(100, 100);
  expect(seen).toMatchObject({ drawn: [], waits: 'mouse' });
  rest();
  mouse.hover(150, 120);
  mouse.click(200, 180);
  expect(seen).toMatchObject(dragged.seen);
});

test('between the two clicks, what is drawn goes along with what hovers, and where nothing does only its corner is seen', () => {
  for (const kind of ['mouse', 'pen', 'finger'] as const) {
    const all = page();
    all[kind].click(100, 100);
    const by = kind === 'finger' ? 'touch' : kind;
    expect(all.seen, kind).toMatchObject({ draft: null, waits: by });
    all.rest();
    all.finger.hover(140, 140);
    expect(all.seen.draft, 'a finger does not hover').toBeNull();
    all.mouse.hover(150, 120);
    all.pen.hover(160, 130);
    expect(all.seen, kind).toMatchObject({ draft: '100,100 to 160,130', waits: by, drawn: [] });
    all[kind].click(200, 180);
    expect(all.seen, kind).toMatchObject({ drawn: ['100,100 to 200,180'], draft: null, waits: null });
    // And nothing is left that goes along.
    all.mouse.hover(300, 300);
    expect(all.seen.draft).toBeNull();
  }
});

test('when the page is scrolled under a mouse that stands still, what is drawn goes on to where it is now', () => {
  const { mouse, clicks, seen } = page();
  mouse.click(100, 100);
  clicks.scrolled();
  expect(seen.draft).toBe('100,100 to 100,100');
  mouse.hover(150, 120);
  seen.draft = null;
  clicks.scrolled();
  expect(seen.draft).toBe('100,100 to 150,120');
  // A finger that has left is nowhere.
  const touched = page();
  touched.finger.click(100, 100);
  touched.clicks.scrolled();
  expect(touched.seen.draft).toBeNull();
});

test('a press may slip a little and is still a click, but what draws something is a drag as ever', () => {
  const { mouse, seen, rest } = page();
  mouse.click(100, 100, 4);
  expect(seen).toMatchObject({ drawn: [], waits: 'mouse' });
  rest();
  mouse.click(200, 180, 9);
  expect(seen).toMatchObject({ drawn: ['100,100 to 209,180'], waits: null });
  rest();
  mouse.click(300, 300, 6);
  expect(seen).toMatchObject({ drawn: ['100,100 to 209,180', '300,300 to 306,300'], waits: null });
  // One that goes away and comes back has drawn nothing, and was no click either.
  rest();
  mouse.down(100, 100);
  mouse.move(200, 200);
  mouse.move(100, 100);
  mouse.up();
  expect(seen).toMatchObject({ draft: null, waits: null });
  expect(seen.drawn).toHaveLength(2);
});

test('a drag gives up the corner that waits, and draws what it always did', () => {
  const { mouse, seen, rest } = page();
  mouse.click(100, 100);
  rest();
  mouse.down(200, 200);
  expect(seen).toMatchObject({ draft: '100,100 to 200,200', waits: 'mouse' });
  mouse.move(211, 200);
  expect(seen).toMatchObject({ draft: '200,200 to 211,200', waits: null });
  mouse.move(260, 240);
  mouse.up();
  expect(seen).toMatchObject({ drawn: ['200,200 to 260,240'], draft: null, waits: null });

  // Also if it began on something that is there already, which it moves then.
  rest();
  mouse.click(100, 100);
  rest();
  mouse.down(200, 200, 'box');
  mouse.move(260, 240);
  mouse.up();
  expect(seen.drawn).toEqual(['200,200 to 260,240', 'takes box', '200,200 to 260,240']);
});

test('the second click counts wherever it is, also on something that is there already', () => {
  const { mouse, seen, rest, finger } = page();
  mouse.click(100, 100);
  rest();
  mouse.down(200, 200, 'box');
  mouse.up();
  expect(seen).toMatchObject({ drawn: ['100,100 to 200,200'], waits: null });
  rest();
  finger.tap(100, 100);
  rest();
  finger.tap(300, 200, 'box');
  expect(seen).toMatchObject({ drawn: ['100,100 to 200,200', '100,100 to 300,200'], waits: null });
});

test('a click sets a corner only where nothing else is meant', () => {
  const { mouse, seen, finger, rest } = page();
  // Something is chosen, and the click lets go of it.
  seen.free = false;
  mouse.click(100, 100);
  rest();
  finger.tap(100, 100);
  expect(seen).toMatchObject({ drawn: ['tapped'], draft: null, waits: null });
  seen.free = true;
  rest();
  mouse.down(100, 100, 'box');
  mouse.up();
  expect(seen).toMatchObject({ drawn: ['tapped', 'takes box'], waits: null });
});

test('a double click gives the corner up, and a third click begins nothing new', () => {
  for (const kind of ['mouse', 'finger'] as const) {
    for (const [slip, times] of [[0, 2], [0, 3], [20, 2], [20, 3], [0, 4]] as const) {
      const all = page();
      for (let time = 0; time < times; time++) {
        all.clock.time += 120;
        if (kind === 'mouse') all.mouse.click(100 + time * slip, 100);
        else all.finger.tap(100 + time * slip, 100);
        if (time > 0) expect(all.seen, `${kind}, ${time + 1} times, ${slip} apart`).toMatchObject({ draft: null, waits: null });
      }
      expect(all.seen.drawn.filter((what) => what !== 'tapped')).toEqual([]);
      // The next one that is meant for itself counts again.
      all.rest();
      all.mouse.click(100, 100);
      expect(all.seen.waits).toBe('mouse');
    }
  }
});

test('a double click that lets go of something begins nothing either', () => {
  const { mouse, seen } = page();
  seen.free = false;
  mouse.click(100, 100);
  seen.free = true;
  mouse.click(100, 100);
  expect(seen).toMatchObject(NOTHING);
});

test('two quick clicks that are apart are no double click', () => {
  const { mouse, seen } = page();
  mouse.click(100, 100);
  mouse.click(140, 100);
  expect(seen).toMatchObject({ drawn: ['100,100 to 140,100'], waits: null });
});

test('a second click in the place of the first one draws nothing, however late it comes', () => {
  const { mouse, seen, rest } = page();
  mouse.click(100, 100);
  rest();
  mouse.click(102, 101);
  expect(seen).toMatchObject(NOTHING);
});

test('a finger that is let go before it has rested clicks as well', () => {
  const { finger, seen, rest } = page();
  finger.tap(100, 100);
  expect(seen).toMatchObject({ drawn: [], draft: null, waits: 'touch' });
  rest();
  finger.tap(200, 180);
  expect(seen).toMatchObject({ drawn: ['100,100 to 200,180'], waits: null });
});

test('there is one corner on all the pages, and a press on another one begins anew there', () => {
  for (const kind of ['click', 'tap'] as const) {
    const all = desk();
    const [first, other] = [page(all, all), page(all, all)];
    const press = ({ finger, mouse }: Page, x: number, y: number) => (kind === 'tap' ? finger.tap(x, y) : mouse.click(x, y));
    press(first, 100, 100);
    first.rest();
    press(other, 100, 400);
    expect([first.seen.waits, first.seen.draft]).toEqual([null, null]);
    expect(other.seen.waits).not.toBeNull();
    other.rest();
    press(other, 200, 500);
    expect(first.seen).toMatchObject(NOTHING);
    expect(other.seen).toMatchObject({ drawn: ['100,400 to 200,500'], waits: null });
  }
  // A double click that meets the edges of two pages is still one.
  const all = desk();
  const [first, other] = [page(all, all), page(all, all)];
  first.mouse.click(100, 100);
  other.mouse.click(100, 115);
  expect(first.seen).toMatchObject(NOTHING);
  expect(other.seen).toMatchObject(NOTHING);
});

test('two fingers give it up, and a thumb that holds the phone does not', () => {
  const held = page();
  held.finger.tap(100, 100);
  held.rest();
  held.finger.touch(300, 300);
  held.clock.time += 100;
  held.second.touch(340, 340);
  expect(held.seen).toMatchObject(NOTHING);

  // Where a finger draws at once, the first of the two was taken for the second corner.
  const drawn = page();
  drawn.finger.click(100, 100);
  drawn.rest();
  drawn.finger.down(200, 200);
  drawn.clicks.drop({ type: 'pointerdown', pointerType: 'touch' } as PointerEvent);
  expect(drawn.seen).toMatchObject(NOTHING);

  const thumb = page();
  thumb.finger.touch(10, 300);
  thumb.rest();
  thumb.second.click(100, 100);
  expect(thumb.seen.waits).toBe('touch');
  thumb.rest();
  thumb.second.click(200, 180);
  expect(thumb.seen).toMatchObject({ drawn: ['100,100 to 200,180'], waits: null });
});

test('a press that the system takes back, or that was let go out of sight, is no click, and the corner goes on waiting', () => {
  for (const ends of ['cancel', 'upUnseen'] as const) {
    const { mouse, seen, rest } = page();
    mouse.down(100, 100);
    mouse[ends]();
    expect(seen, ends).toMatchObject(NOTHING);
    mouse.click(100, 100);
    rest();
    mouse.down(200, 200);
    mouse[ends]();
    expect(seen, ends).toMatchObject({ drawn: [], draft: null, waits: 'mouse' });
    rest();
    mouse.click(200, 180);
    expect(seen, ends).toMatchObject({ drawn: ['100,100 to 200,180'], waits: null });
  }
});

test('a finger that only stops a page that glides sets no corner, neither the first nor the second', () => {
  const all = desk();
  const { finger, seen, clicks, rest } = page(all, all);
  const glide = () => {
    for (let frame = 0; frame < 4; frame++) all.glass.hearScroll({ target: all.glass as unknown as EventTarget, timeStamp: (all.time += 16) });
  };
  glide();
  finger.click(100, 100);
  expect(seen).toMatchObject(NOTHING);
  rest();
  finger.click(100, 100);
  expect(seen.waits).toBe('touch');
  rest();
  glide();
  finger.click(200, 180);
  expect(seen).toMatchObject({ drawn: [], draft: null, waits: 'touch' });
  // Or the page was too busy to say so before the press.
  rest();
  finger.down(200, 180);
  glide();
  finger.up();
  expect(seen).toMatchObject({ drawn: [], draft: null, waits: 'touch' });
  rest();
  finger.click(200, 180);
  expect(seen).toMatchObject({ drawn: ['100,100 to 200,180'], waits: null });
  clicks.giveUp();
});

test('Escape and Undo give it up and do nothing else, and Redo does what it always does', () => {
  const { mouse, seen, rest, key } = page();
  for (const [name, options, isTaken] of [['Escape', {}, true], ['z', { ctrl: true }, true], ['z', { ctrl: true, shift: true }, false], ['y', { ctrl: true }, false]] as const) {
    rest();
    expect(key(name, options), 'without a corner it is for the page').toBe(false);
    mouse.click(100, 100);
    mouse.hover(150, 150);
    expect(key(name, options), name).toBe(isTaken);
    expect(seen, name).toMatchObject(NOTHING);
    // Nobody makes a double click with a key in between.
    mouse.click(100, 100);
    expect(seen.waits, name).toBe('mouse');
    key('Escape');
  }
});

test('all other keys leave it alone, and so does what is typed', () => {
  const { mouse, seen, key } = page();
  mouse.click(100, 100);
  for (const [name, options] of [['Escape', { field: true }], ['z', { ctrl: true, field: true }], ['Escape', { composing: true }], ['ArrowDown', {}], ['PageDown', {}], ['c', { ctrl: true }]] as const) {
    expect(key(name, options), name).toBe(false);
    expect(seen.waits, name).toBe('mouse');
  }
});

test('whoever presses a button means that, unless it only makes the page larger', () => {
  const { mouse, seen, pressButton } = page();
  mouse.click(100, 100);
  pressButton(true);
  expect(seen.waits).toBe('mouse');
  pressButton();
  expect(seen).toMatchObject(NOTHING);
});

test('it is given up as soon as something else is going on', () => {
  const { mouse, seen, clicks, rest } = page();
  mouse.click(100, 100);
  clicks.check();
  expect(seen.waits).toBe('mouse');
  // While the button is down, something may be chosen that is let go of again.
  rest();
  mouse.down(200, 200);
  seen.free = false;
  clicks.check();
  seen.free = true;
  mouse.up();
  expect(seen).toMatchObject({ drawn: ['100,100 to 200,200'] });
  rest();
  mouse.click(100, 100);
  seen.free = false;
  clicks.check();
  expect(seen).toMatchObject({ draft: null, waits: null });
});

test('what is still heard of a press after it was given up comes to nothing', () => {
  const { mouse, seen, clicks, rest, key } = page();
  mouse.click(100, 100);
  rest();
  mouse.down(200, 200);
  expect(key('Escape')).toBe(true);
  mouse.move(300, 300);
  mouse.up();
  clicks.drop();
  expect(seen).toMatchObject(NOTHING);
});

test('beside the page, a press sets the second corner where it is let go', () => {
  const { mouse, seen, rest } = page();
  mouse.click(100, 100);
  rest();
  mouse.downBeside(900, 180);
  mouse.move(920, 200);
  mouse.up();
  expect(seen).toMatchObject({ drawn: ['100,100 to 920,200'], waits: null });
});

test('what was lifted goes along until the next press puts it down, however far that slips', () => {
  const { mouse, finger, seen, clicks, rest, key, lift } = page();
  for (const [put, where] of [[() => mouse.click(200, 180), '200,180'], [() => mouse.click(200, 180, 30), '230,180'], [() => finger.tap(200, 180), '200,180']] as const) {
    rest();
    seen.drawn = [];
    // Nothing comes of the click itself that has lifted it.
    clicks.hearClick(lift());
    expect(seen).toMatchObject({ draft: null, waits: 'mouse' });
    mouse.hover(150, 150);
    expect(seen).toMatchObject({ draft: '0,0 to 150,150', waits: 'mouse' });
    put();
    expect(seen).toMatchObject({ drawn: [`0,0 to ${where}`], draft: null, waits: null });
  }
  for (const giveUp of [() => key('Escape'), () => key('z', { ctrl: true }), lift]) {
    seen.drawn = [];
    lift();
    mouse.hover(150, 150);
    giveUp();
    expect(seen).toMatchObject(NOTHING);
  }
});

test('a double click on the button that has lifted something does not put it down', () => {
  const { mouse, finger, seen, rest, lift } = page();
  for (const clickAgain of [() => mouse.click(8, 0), () => finger.tap(8, 0)]) {
    lift();
    // The hand is never quite still, and so what goes along with it may have come between the mouse and the button.
    mouse.hover(8, 0);
    clickAgain();
    expect(seen).toMatchObject({ drawn: [], waits: 'mouse' });
    rest();
    clickAgain();
    expect(seen.drawn).toHaveLength(1);
    seen.drawn = [];
    rest();
  }
});

test('a page is pressed up to its very edge, and a scrollbar is no place on it', () => {
  // Both are 300.4 by 422.4 pixels large, and the second one has a scrollbar at the bottom.
  const [sheet, sheets] = [422, 407].map((clientHeight) => ({
    clientLeft: 0, clientTop: 0, clientWidth: 300, clientHeight, offsetWidth: 300, offsetHeight: 422, getBoundingClientRect: () => ({ left: 10, top: 20 }),
  }) as unknown as Element);
  const press = (area: Element | undefined, clientX: number, clientY: number) => isOnScrollbar(area!, { clientX, clientY });
  expect(press(sheet, 310.2, 442.2)).toBe(false);
  expect(press(sheets, 310.2, 426)).toBe(false);
  expect(press(sheets, 200, 427)).toBe(true);
});
