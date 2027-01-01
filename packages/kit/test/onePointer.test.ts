import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { onePointer, watchGlass, type Finger } from '../src/useOnePointer.ts';

/** What is seen of the page. */
let view: { scale: number; pageLeft: number; pageTop: number };
/** Where the page stands. */
let page: { scrollX: number; scrollY: number };
/** How far it has been scrolled by now. */
const scrolled = () => ({ left: page.scrollX - 1000, top: page.scrollY - 1000 });
let frames: Map<number, () => void>;
const nextFrame = () => {
  const all = frames;
  frames = new Map();
  for (const act of all.values()) act();
};

beforeEach(() => {
  view = { scale: 1, pageLeft: 0, pageTop: 0 };
  page = { scrollX: 1000, scrollY: 1000 };
  frames = new Map();
  vi.stubGlobal('window', Object.assign(page, {
    visualViewport: view,
    scrollTo: ({ left, top }: { left: number; top: number }) => void Object.assign(page, { scrollX: left, scrollY: top }),
  }));
  let asked = 0;
  vi.stubGlobal('requestAnimationFrame', (act: () => void) => {
    frames.set(++asked, act);
    return asked;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
});
afterEach(() => void vi.unstubAllGlobals());

interface Press {
  pointerId?: number;
  button?: number;
  buttons?: number;
  isPrimary?: boolean;
  getCoalescedEvents?: () => { timeStamp: number; clientX: number; clientY: number; pageX: number; pageY: number }[];
}

const TEXT_BOX = new EventTarget();

/** A canvas, and the pointers over it. What it makes of what they do is in `done`. */
function start(options?: Parameters<typeof onePointer>[1], what: Finger = 'draws') {
  const [canvas, wholePage] = [new EventTarget(), new EventTarget()];
  const glass = watchGlass();
  const hand = onePointer(glass, options);
  const done: string[] = [];
  let timeStamp = 10_000;
  const pointer = (name: string, pointerType: string, own: Press = {}) => {
    let last: [number, number] = [100, 100];
    const tell = (type: string, [clientX, clientY]: [number, number], other: Press, onCanvas = true) => {
      last = [clientX, clientY];
      const place = { clientX, clientY, pageX: clientX + page.scrollX, pageY: clientY + page.scrollY };
      const composedPath = () => [canvas, wholePage];
      const target = onCanvas ? canvas : TEXT_BOX;
      const event = { type, target, pointerType, pointerId: 1, isPrimary: true, button: -1, buttons: 0, ...place, timeStamp, composedPath, ...own, ...other };
      glass.hear(event);
      if (hand.hadRested(event) && hand.rested()) done.push(`begin, by the ${name}`);
      for (const step of hand.hear(event)) done.push(`${step}, by the ${name}`);
      if (type === 'pointerdown' && onCanvas && hand.takes(event, what) && hand.isDrawing()) done.push(`begin, by the ${name}`);
    };
    return {
      down: (x = 100, y = 100, press: Press = {}) => tell('pointerdown', [x, y], { button: 0, buttons: 1, ...press }),
      /** Somewhere else on the page, such as in a text box. */
      downBeside: (press: Press = {}) => tell('pointerdown', [0, 0], { button: 0, buttons: 1, ...press }, false),
      move: (x: number, y = 100, buttons = 1) => tell('pointermove', [x, y], { buttons }),
      /** Where it went while the page was busy, and how long after the place before. Then the page hears of all that in one move. */
      goUnheard: (...way: [time: number, x: number][]) => {
        const places = way.map(([time, x]) => ({ timeStamp: (timeStamp += time), clientX: x, clientY: 100, pageX: x, pageY: 100 }));
        tell('pointermove', [places.at(-1)!.clientX, 100], { buttons: 1, getCoalescedEvents: () => places });
      },
      up: ([x, y] = last) => tell('pointerup', [x, y], { button: 0 }),
      cancel: () => tell('pointercancel', [0, 0], {}),
    };
  };
  return {
    done,
    pointer,
    pen: pointer('pen', 'pen', { pointerId: 5 }),
    mouse: pointer('mouse', 'mouse'),
    finger: pointer('finger', 'touch', { pointerId: 7 }),
    second: pointer('second finger', 'touch', { pointerId: 8, isPrimary: false }),
    wait: (ms: number) => {
      timeStamp += ms;
      nextFrame();
    },
    /** The page is busy for so long, and hears of nothing. */
    stall: (ms: number) => void (timeStamp += ms),
    /** The time that a finger has to rest is up. */
    rest: () => void (hand.rested() && done.push('begin, by the finger')),
    /** Whether Escape was for the line. */
    escape: () => hand.giveUp(),
    /** The page glides on by itself, for so many frames, or something on it does. A busy one has a frame only `every` so many milliseconds. */
    glide: (count: number, { area = wholePage, every = 16 }: { area?: EventTarget; every?: number } = {}) => {
      for (let frame = 0; frame < count; frame++) {
        glass.hearScroll({ target: area, timeStamp: (timeStamp += every) });
        nextFrame();
      }
    },
    holdsPage: () => hand.holdsPage(),
    leave: () => hand.leave(),
    /** One finger leaves the glass, and so many are still there. */
    fingerLeaves: (identifier: number, left: number) => {
      const list = (...identifiers: number[]) => identifiers.map((id) => ({ identifier: id })) as unknown as TouchList;
      glass.hearLeave({ changedTouches: list(identifier), touches: list(...Array.from({ length: left }, (_, index) => 100 + index)) });
    },
    /** Something becomes of the text box that is only heard once no finger is on it any more. */
    textBoxIsUsed: () => glass.hearAfterFinger({ target: TEXT_BOX }),
  };
}

test('what a pointer has begun is its own until it lets go', () => {
  // A pen that comes down beside a mouse, or the other way round, is no accident. But the line is not its own.
  for (const [one, other] of [['pen', 'finger'], ['pen', 'mouse'], ['mouse', 'finger'], ['mouse', 'pen'], ['finger', 'second']] as const) {
    const { done, ...hands } = start();
    hands[one].down();
    hands[other].down(300);
    hands[one].move(120);
    hands[other].move(320);
    hands[other].up();
    hands[other].down(300);
    hands[other].cancel();
    hands[one].move(140);
    hands[one].up();
    expect(done, `${one}, with a ${other} beside it`).toEqual([`begin, by the ${one}`, `move, by the ${one}`, `move, by the ${one}`, `end, by the ${one}`]);
  }
});

test('a line goes to where its pointer lets go, also if nothing was heard of it in between', () => {
  for (const one of ['pen', 'mouse', 'finger'] as const) {
    const { done, ...hands } = start();
    hands[one].down(100, 100);
    hands[one].up([160, 100]);
    hands[one].down(100, 100);
    hands[one].up([100, 160]);
    expect(done).toEqual(Array(2).fill([`begin, by the ${one}`, `move, by the ${one}`, `end, by the ${one}`]).flat());

    // It has not moved at all, or not since it was last heard of.
    done.length = 0;
    hands[one].down(100, 100);
    hands[one].up([100, 100]);
    hands[one].down(100, 100);
    hands[one].move(160, 100);
    hands[one].up([160, 100]);
    expect(done).toEqual(['begin', 'end', 'begin', 'move', 'end'].map((step) => `${step}, by the ${one}`));
  }
});

test('a pen and a mouse go before a finger, which may be the palm', () => {
  for (const tool of ['pen', 'mouse'] as const) {
    const { done, finger, ...hands } = start();
    finger.down();
    finger.move(130);
    hands[tool].down(200);
    finger.move(140);
    finger.up();
    hands[tool].up();
    expect(done).toEqual(['begin, by the finger', 'move, by the finger', `drop, by the ${tool}`, `begin, by the ${tool}`, `end, by the ${tool}`]);
  }
});

test('a pen need not come down on the canvas, or at all, to tell a finger from a palm', () => {
  const beside = start();
  beside.finger.down();
  beside.pen.downBeside();
  expect(beside.done).toEqual(['begin, by the finger', 'drop, by the pen']);

  const above = start();
  above.finger.down();
  above.pen.move(200, 100, 0);
  expect(above.done).toEqual(['begin, by the finger', 'drop, by the pen']);

  // A mouse that is only nudged says nothing about a finger.
  const { done, finger, mouse } = start();
  finger.down();
  mouse.move(200, 100, 0);
  finger.up();
  expect(done).toEqual(['begin, by the finger', 'end, by the finger']);
});

test('after a pen, fingers do nothing for a while, and then they draw again', () => {
  const { done, pen, finger, mouse, wait } = start();
  pen.down();
  pen.up();
  done.length = 0;
  wait(500);
  finger.down();
  finger.move(150);
  finger.up();
  // As long as it is near the glass, it is in the hand.
  pen.move(200, 100, 0);
  wait(1900);
  finger.down();
  finger.up();
  expect(done).toEqual([]);
  wait(200);
  finger.down();
  finger.up();
  expect(done).toEqual(['begin, by the finger', 'end, by the finger']);

  // After a mouse they need not wait: no hand that holds one lies on the glass.
  done.length = 0;
  mouse.down();
  mouse.up();
  finger.down();
  expect(done).toEqual(['begin, by the mouse', 'end, by the mouse', 'begin, by the finger']);
});

test('the button of a pen and its other end draw nothing, and still say that the finger is a palm', () => {
  for (const [button, buttons] of [[2, 2], [5, 32]] as const) {
    const { done, pen, finger } = start();
    finger.down();
    pen.down(200, 100, { button, buttons });
    pen.move(220, 100, buttons);
    pen.up();
    finger.up();
    finger.down();
    expect(done).toEqual(['begin, by the finger', 'drop, by the pen']);
  }
});

test('what the system takes back does not count', () => {
  for (const one of ['finger', 'pen'] as const) {
    const { done, ...hands } = start();
    hands[one].down();
    hands[one].move(150);
    hands[one].cancel();
    hands[one].up();
    expect(done).toEqual([`begin, by the ${one}`, `move, by the ${one}`, `drop, by the ${one}`]);
  }
});

test('a pointer that was let go out of sight has let go', () => {
  const { done, mouse, finger, wait } = start();
  mouse.down();
  mouse.move(150);
  // Over another window. When it is back, no button is pressed any more.
  mouse.move(300, 200, 0);
  mouse.move(310, 200, 0);
  expect(done).toEqual(['begin, by the mouse', 'move, by the mouse', 'end, by the mouse']);

  // A finger does not come back. But the first one on the glass is not the first as long as there is another.
  done.length = 0;
  finger.down();
  finger.move(150);
  wait(5000);
  finger.down(200, 100, { pointerId: 9 });
  expect(done).toEqual(['begin, by the finger', 'move, by the finger', 'drop, by the finger', 'begin, by the finger']);
});

test('where two fingers make the page larger, they do not draw', () => {
  const { done, finger, second } = start({ zooms: true });
  finger.down();
  finger.move(104);
  second.down(300);
  finger.move(80);
  second.move(320);
  second.up();
  finger.up();
  expect(done).toEqual(['begin, by the finger', 'move, by the finger', 'drop, by the second finger']);
});

test('two fingers that come down one after the other move the page, and leave nothing of a line', () => {
  const { done, finger, second, pointer, wait } = start({ zooms: true });
  const third = pointer('third finger', 'touch', { pointerId: 9, isPrimary: false });
  finger.down(100, 500);
  finger.move(100, 440);
  wait(100);
  second.down(200, 500);
  expect(done).toEqual(['begin, by the finger', 'move, by the finger', 'drop, by the second finger']);

  // The page goes along with the middle between them, whatever else touches the glass.
  finger.move(110, 400);
  third.down(300, 500);
  third.move(300, 300);
  second.move(210, 460);
  nextFrame();
  expect(scrolled()).toEqual({ left: -10, top: 40 });
  third.up();

  // Then only one of them is left, and with it the page goes as far as it does.
  finger.up();
  nextFrame();
  third.down(300, 500);
  second.move(210, 440);
  nextFrame();
  expect(scrolled()).toEqual({ left: -10, top: 60 });
  // The last part of the way is also gone, although nobody is on the glass any more.
  second.up([210, 430]);
  nextFrame();
  expect(scrolled()).toEqual({ left: -10, top: 70 });
  third.move(300, 300);
  third.up();
  expect(done).toHaveLength(3);

  finger.down();
  finger.up([160, 100]);
  nextFrame();
  expect(done.slice(3)).toEqual(['begin, by the finger', 'move, by the finger', 'end, by the finger']);
  expect(scrolled()).toEqual({ left: -10, top: 70 });
});

test('however slowly two fingers go, the page stays with them', () => {
  const { finger, second } = start({ zooms: true });
  finger.down(100, 500);
  second.down(200, 500);
  for (let step = 1; step <= 25; step++) {
    // One of them is heard of before the frame, and the other one after it.
    finger.move(100, 500 - step);
    nextFrame();
    second.move(200, 500 - step);
    // Safari would leave out a part of a pixel.
    expect(page.scrollY).toBe(1000 + step);
  }
  nextFrame();
  expect(scrolled()).toEqual({ left: 0, top: 25 });
});

test('as soon as the browser takes the two fingers for itself, the page leaves the rest to it', () => {
  const { finger, second } = start({ zooms: true });
  finger.down(100, 500);
  second.down(200, 500);
  finger.move(100, 490);
  second.move(200, 490);
  nextFrame();
  // Not even what it has heard since then.
  finger.move(100, 480);
  second.move(200, 480);
  finger.cancel();
  second.cancel();
  finger.move(100, 400);
  second.move(200, 400);
  nextFrame();
  expect(scrolled()).toEqual({ left: 0, top: 10 });
});

test('once the canvas has gone, nothing scrolls the page for it any more', () => {
  const { finger, second, leave } = start({ zooms: true });
  finger.down(100, 500);
  second.down(200, 500);
  finger.move(100, 400);
  second.move(200, 400);
  leave();
  nextFrame();
  expect(scrolled()).toEqual({ left: 0, top: 0 });
});

test('a pen and a mouse go before two fingers as well, and so does a finger that comes when they have left out of sight', () => {
  for (const tool of ['pen', 'mouse', 'finger'] as const) {
    const { done, second, ...hands } = start({ zooms: true });
    hands.finger.down();
    second.down(300);
    done.length = 0;
    hands[tool].down();
    second.move(200);
    hands[tool].up([160, 100]);
    nextFrame();
    expect(done).toEqual(['begin', 'move', 'end'].map((step) => `${step}, by the ${tool}`));
    expect(scrolled()).toEqual({ left: 0, top: 0 });
  }
});

test('of two fingers one can come down beside the canvas, and the other one still draws nothing', () => {
  const { done, finger, second, wait } = start({ zooms: true });
  finger.downBeside();
  wait(100);
  second.down();
  second.up([160, 100]);
  expect(done).toEqual([]);

  // A thumb that holds the phone stays there.
  wait(300);
  second.down();
  second.up([160, 100]);
  expect(done).toEqual(['begin, by the second finger', 'move, by the second finger', 'end, by the second finger']);
});

test('a line that has been under way for a while ends only if the page does get larger or moves', () => {
  for (const [zoomed, change] of [[false, {}], [true, { scale: 1.1 }], [true, { pageTop: 40 }]] as const) {
    const { done, finger, second, wait } = start({ zooms: true });
    finger.down();
    finger.move(160);
    // Without a second finger it was something else, such as the keyboard of a phone going away.
    Object.assign(view, { scale: 1, pageTop: 10 });
    finger.move(170);
    wait(400);
    second.down(300);
    finger.move(180);
    Object.assign(view, change);
    finger.move(190);
    finger.up();
    expect(done.slice(3)).toEqual(zoomed ? ['move, by the finger', 'drop, by the finger'] : ['move, by the finger', 'move, by the finger', 'end, by the finger']);
  }
});

test('where a finger scrolls the page, it has to rest before it draws', () => {
  const { done, finger, rest } = start({}, 'rests');
  finger.down(100);
  finger.move(103);
  rest();
  finger.move(140);
  finger.up();
  expect(done).toEqual(['begin, by the finger', 'move, by the finger', 'end, by the finger']);

  // A tap is no drawing either, and what it means is for the tool to say.
  done.length = 0;
  finger.down();
  finger.up();
  rest();
  expect(done).toEqual(['tap, by the finger']);
});

test('a busy page can still tell a finger that had rested from one that scrolls', () => {
  const { done, finger, second, wait, holdsPage } = start({}, 'rests');
  finger.down();
  // Nobody holds a finger quite still.
  finger.goUnheard([100, 104], [220, 108], [16, 130]);
  expect(holdsPage()).toBe(true);
  finger.goUnheard([400, 160]);
  finger.up();
  expect(done).toEqual(['begin', 'move', 'move', 'end'].map((step) => `${step}, by the finger`));

  done.length = 0;
  finger.down();
  finger.goUnheard([40, 110], [400, 160]);
  finger.up();
  // An older Safari does not say when it left. Most fingers are there to scroll.
  finger.down();
  wait(400);
  finger.move(160);
  finger.up();
  // What another one does says nothing about this one.
  finger.down();
  second.goUnheard([400, 160]);
  finger.move(160);
  finger.up();
  expect(done).toEqual([]);
});

test('until it has rested, a finger can be about to scroll or to make the page larger, or it is the palm', () => {
  const others: [string, (hands: ReturnType<typeof start>) => void][] = [
    ['it has gone too far', ({ finger }) => finger.move(108)],
    ['it is over before the page hears of it', ({ finger }) => finger.up([160, 100])],
    ['the browser has taken it to scroll', ({ finger }) => finger.cancel()],
    ['there is a second one', ({ second }) => second.down(300)],
    ['a pen comes near', ({ pen }) => pen.move(200, 100, 0)],
  ];
  for (const [why, happens] of others) {
    const hands = start({}, 'rests');
    hands.finger.down();
    happens(hands);
    hands.rest();
    hands.finger.move(200);
    hands.finger.up();
    expect(hands.done, why).toEqual([]);
  }

  // A pen and a mouse do not scroll, so they begin at once. By then it is their line, and the finger has none.
  for (const tool of ['pen', 'mouse'] as const) {
    const hands = start({}, 'rests');
    hands.finger.down();
    hands[tool].down();
    hands.rest();
    hands.finger.up();
    expect(hands.done).toEqual([`begin, by the ${tool}`]);
  }
});

test('a finger is the first one also if Safari never said that the one before was lifted', () => {
  // What brings up the menu with "Paste" is kept from the page: it hears of the press, and of nothing after that.
  const ways: Record<string, (hands: ReturnType<typeof start>) => void> = {
    'its end comes only with the next finger': ({ fingerLeaves }) => fingerLeaves(1, 1),
    'something was pasted there': ({ textBoxIsUsed }) => textBoxIsUsed(),
    'none is left on the glass': ({ fingerLeaves }) => fingerLeaves(9, 0),
  };
  for (const [way, use] of Object.entries(ways)) {
    for (const [what, begins] of [['rests', ['begin, by the finger']], ['draws', []]] as const) {
      const hands = start({ zooms: true }, what);
      hands.pointer('lost finger', 'touch').downBeside();
      hands.wait(50);
      use(hands);
      const next = hands.pointer('next finger', 'touch', { pointerId: 2, isPrimary: false });
      next.down();
      hands.rest();
      expect(hands.done, `${way}, and the next one ${what}`).toEqual(begins.length > 0 ? begins : ['begin, by the next finger']);
      // And one beside it is the second.
      hands.wait(50);
      hands.second.down(200);
      expect(hands.done.at(-1)).toMatch(/^drop, /);
    }
  }
});

test('a palm that holds the page is still there, whatever becomes of a text box or of other fingers', () => {
  const { done, second, pointer, wait, rest, fingerLeaves, textBoxIsUsed } = start({}, 'rests');
  const palm = pointer('palm', 'touch', { pointerId: 3 });
  palm.down();
  palm.cancel();
  wait(1000);
  textBoxIsUsed();
  fingerLeaves(9, 1);
  second.down(300);
  rest();
  expect(done).toEqual([]);
});

test('where it takes only a tap, a finger that goes any further scrolls the page', () => {
  const { done, finger, second, wait, holdsPage } = start({}, 'taps');
  // Nobody holds a finger quite still, or lifts it at once.
  finger.down();
  finger.move(107);
  wait(1000);
  expect(holdsPage()).toBe(false);
  finger.up();
  expect(done).toEqual(['begin', 'move', 'end'].map((step) => `${step}, by the finger`));

  const scrolling: ((finger: ReturnType<typeof start>['finger']) => void)[] = [
    (finger) => finger.cancel(),
    // Not every browser says so if there is nothing to scroll to.
    (finger) => finger.move(100, 111),
    (finger) => finger.up([160, 100]),
  ];
  for (const goesOn of scrolling) {
    done.length = 0;
    finger.down();
    goesOn(finger);
    finger.up();
    expect(done).toEqual(['begin, by the finger', 'drop, by the finger']);
  }

  // Also beside a thumb that holds the phone.
  done.length = 0;
  finger.downBeside();
  wait(1000);
  second.down();
  second.up();
  expect(done).toEqual(['begin, by the second finger', 'end, by the second finger']);
});

test('the page stays where it is under what takes hold of something, and otherwise the browser is left alone', () => {
  const holds = (finger: Finger, by: 'finger' | 'pen') => {
    const hands = start({}, finger);
    hands[by].down();
    const before = hands.holdsPage();
    hands.rest();
    const after = hands.holdsPage();
    hands[by].up();
    expect(hands.holdsPage()).toBe(false);
    return [before, after];
  };
  expect(holds('holds', 'finger')).toEqual([true, true]);
  expect(holds('rests', 'finger')).toEqual([false, true]);
  expect(holds('taps', 'finger')).toEqual([false, false]);
  // Nothing scrolls there. And once its moves have been held back, Safari does not make the page larger any more.
  expect(holds('draws', 'finger')).toEqual([false, false]);
  // A pen draws at once, wherever it is.
  for (const finger of ['holds', 'rests', 'taps'] as const) expect(holds(finger, 'pen'), finger).toEqual([true, true]);

  // Chromium would set off to glide after a quick stroke, although nothing scrolls, and lose the next tap.
  Object.assign(page, { InputDeviceCapabilities: Object });
  expect(holds('draws', 'finger')).toEqual([true, true]);
  expect(holds('draws', 'pen')).toEqual([true, true]);
  expect(holds('taps', 'finger')).toEqual([false, false]);
  expect(holds('rests', 'finger')).toEqual([false, true]);
  // Two fingers are for the browser again, also if the second one comes so late that it may be the palm.
  for (const late of [100, 400]) {
    const { finger, second, wait, holdsPage } = start({ zooms: true });
    finger.down();
    finger.move(160);
    expect(holdsPage()).toBe(true);
    wait(late);
    second.down(300);
    expect(holdsPage(), `${late} ms`).toBe(false);
  }
});

test('a finger that comes down while the page glides only stops it', () => {
  for (const what of ['holds', 'rests', 'taps'] as const) {
    const { done, finger, glide, rest, stall, wait } = start({}, what);
    glide(20);
    finger.down();
    rest();
    finger.up();
    expect(done, what).toEqual([]);
    // A busy phone has only a few frames for that, and long ones.
    wait(1000);
    glide(4, { every: 400 });
    stall(400);
    finger.down();
    rest();
    finger.up();
    expect(done, what).toEqual([]);

    // On an idle one there are frames at the very end in which it does not get on by a whole pixel.
    wait(1000);
    glide(20);
    wait(100);
    finger.down();
    rest();
    finger.up();
    expect(done, what).toEqual([]);

    const line = ['begin, by the finger', 'end, by the finger'];
    // It has come to rest since, or it was only put somewhere else.
    wait(200);
    finger.down();
    rest();
    finger.up();
    wait(500);
    glide(2);
    finger.down();
    rest();
    finger.up();
    expect(done, what).toEqual([...line, ...line]);
    // It was so busy that nothing says so. But a finger that comes that late is not there to stop anything.
    glide(20);
    stall(700);
    finger.down();
    rest();
    finger.up();
    expect(done.slice(4), what).toEqual(line);
  }

  // Chromium moves a page that has been made larger only under the glass. The window is not told, and the view is.
  const { done, finger, glide } = start({}, 'taps');
  glide(20, { area: window.visualViewport! });
  finger.down();
  finger.up();
  expect(done).toEqual([]);

  // Where one finger never scrolls, it draws at once all the same, and so does a pen.
  for (const [what, tool] of [['draws', 'finger'], ['taps', 'pen']] as const) {
    const { done, glide, ...hands } = start({}, what);
    glide(20);
    hands[tool].down();
    expect(done).toEqual([`begin, by the ${tool}`]);
  }
});

test('a page that was too busy to say that it glides can still say so while the finger rests', () => {
  for (const enlarged of [false, true]) {
    const { done, finger, glide, rest, stall, wait } = start({}, 'rests');
    const goOn = (frames: number) => glide(frames, enlarged ? { area: window.visualViewport! } : {});
    for (const rests of [true, false]) {
      goOn(5);
      stall(900);
      finger.down();
      goOn(1);
      if (rests) rest();
      finger.move(102);
      finger.up();
    }
    expect(done).toEqual([]);

    // It was put somewhere else right before that, and only once.
    wait(1000);
    finger.down();
    goOn(1);
    rest();
    finger.up();
    expect(done).toEqual(['begin, by the finger', 'end, by the finger']);
  }
});

test('what scrolls beside it takes nothing away under the finger', () => {
  for (const what of ['holds', 'rests', 'taps'] as const) {
    const { done, finger, glide, rest } = start({}, what);
    // A text box that grows while somebody types scrolls a little with every letter.
    const beside = { area: new EventTarget() };
    glide(20, beside);
    finger.down();
    glide(1, beside);
    rest();
    finger.up();
    expect(done, what).toEqual(['begin, by the finger', 'end, by the finger']);
  }
});

test('Escape gives a line up, and whatever its pointer still does comes to nothing', () => {
  for (const one of ['pen', 'mouse', 'finger'] as const) {
    const { done, escape, ...hands } = start();
    // There is nothing yet that it could be for.
    expect(escape()).toBe(false);
    hands[one].down();
    expect(escape()).toBe(true);
    hands[one].move(150);
    hands[one].up();
    expect(escape()).toBe(false);
    expect(done).toEqual([`begin, by the ${one}`]);
  }
  const { finger, rest, escape, done } = start({}, 'rests');
  finger.down();
  expect(escape()).toBe(false);
  rest();
  expect(escape()).toBe(true);
  expect(done).toEqual(['begin, by the finger']);
});
