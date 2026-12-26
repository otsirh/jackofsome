import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { onePointer, watchPen } from '../src/useOnePointer.ts';

/** What is seen of the page. */
let view: { scale: number; pageLeft: number; pageTop: number };

beforeEach(() => {
  view = { scale: 1, pageLeft: 0, pageTop: 0 };
  vi.stubGlobal('window', { visualViewport: view });
});
afterEach(() => void vi.unstubAllGlobals());

interface Press {
  pointerId?: number;
  button?: number;
  buttons?: number;
  isPrimary?: boolean;
}

/** A canvas, and the pointers over it. What it makes of what they do is in `done`. If it `scrolls`, a finger has to rest first. */
function start(options?: Parameters<typeof onePointer>[1], scrolls = false) {
  const pens = watchPen();
  const hand = onePointer(pens, options);
  const done: string[] = [];
  let timeStamp = 10_000;
  const pointer = (name: string, pointerType: string, own: Press = {}) => {
    let last: [number, number] = [100, 100];
    const tell = (type: string, [clientX, clientY]: [number, number], other: Press, onCanvas = true) => {
      last = [clientX, clientY];
      const event = { type, pointerType, pointerId: 1, isPrimary: true, button: -1, buttons: 0, clientX, clientY, timeStamp, ...own, ...other };
      pens.hear(event);
      for (const step of hand.hear(event)) done.push(`${step}, by the ${name}`);
      const rests = scrolls && pointerType === 'touch';
      if (type === 'pointerdown' && onCanvas && hand.takes(event, rests) && !rests) done.push(`begin, by the ${name}`);
    };
    return {
      down: (x = 100, y = 100, press: Press = {}) => tell('pointerdown', [x, y], { button: 0, buttons: 1, ...press }),
      /** Somewhere else on the page, such as on the toolbar. */
      downBeside: () => tell('pointerdown', [0, 0], { button: 0, buttons: 1 }, false),
      move: (x: number, y = 100, buttons = 1) => tell('pointermove', [x, y], { buttons }),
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
    wait: (ms: number) => void (timeStamp += ms),
    /** The time that a finger has to rest is up. */
    rest: () => void (hand.rested() && done.push('begin, by the finger')),
    /** Whether Escape was for the line. */
    escape: () => hand.giveUp(),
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

test('a line that is under way ends only if the page does get larger or moves', () => {
  for (const [zoomed, change] of [[false, {}], [true, { scale: 1.1 }], [true, { pageTop: 40 }]] as const) {
    const { done, finger, second } = start({ zooms: true });
    finger.down();
    finger.move(160);
    // Without a second finger it was something else, such as the keyboard of a phone going away.
    Object.assign(view, { scale: 1, pageTop: 10 });
    finger.move(170);
    second.down(300);
    finger.move(180);
    Object.assign(view, change);
    finger.move(190);
    finger.up();
    expect(done.slice(3)).toEqual(zoomed ? ['move, by the finger', 'drop, by the finger'] : ['move, by the finger', 'move, by the finger', 'end, by the finger']);
  }
});

test('where a finger scrolls the page, it has to rest before it draws', () => {
  const { done, finger, rest } = start({}, true);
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

test('until it has rested, a finger can be about to scroll or to make the page larger, or it is the palm', () => {
  const others: [string, (hands: ReturnType<typeof start>) => void][] = [
    ['it has gone too far', ({ finger }) => finger.move(108)],
    ['it is over before the page hears of it', ({ finger }) => finger.up([160, 100])],
    ['the browser has taken it to scroll', ({ finger }) => finger.cancel()],
    ['there is a second one', ({ second }) => second.down(300)],
    ['a pen comes near', ({ pen }) => pen.move(200, 100, 0)],
  ];
  for (const [why, happens] of others) {
    const hands = start({}, true);
    hands.finger.down();
    happens(hands);
    hands.rest();
    hands.finger.move(200);
    hands.finger.up();
    expect(hands.done, why).toEqual([]);
  }

  // A pen and a mouse do not scroll, so they begin at once. By then it is their line, and the finger has none.
  for (const tool of ['pen', 'mouse'] as const) {
    const hands = start({}, true);
    hands.finger.down();
    hands[tool].down();
    hands.rest();
    hands.finger.up();
    expect(hands.done).toEqual([`begin, by the ${tool}`]);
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
  const { finger, rest, escape, done } = start({}, true);
  finger.down();
  expect(escape()).toBe(false);
  rest();
  expect(escape()).toBe(true);
  expect(done).toEqual(['begin, by the finger']);
});
