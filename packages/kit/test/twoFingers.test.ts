import { afterEach, expect, test, vi } from 'vitest';
import { twoFingers } from '../src/twoFingers.ts';
import { safariGlass } from './safariGlass.ts';

afterEach(() => void vi.unstubAllGlobals());

const START = 2000;

/** Numbers that look random and are the same every time. */
function randomFrom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Two fingers on the glass of an iPhone, one below the other, and a page under them that starts at `START`. */
function touchGlass(random: () => number, options?: Parameters<typeof safariGlass>[2]) {
  let first: { id: number; x: number; y: number } | null = null;
  const glass = safariGlass(random, (event) => {
    if (event.type !== 'pointerdown') fingers.hear(event);
    else if (event.pointerId === 1) first = { id: 1, x: event.clientX, y: event.clientY };
    else fingers.begin(first!, event);
  }, { start: START, ...options });
  for (const [name, value] of Object.entries(glass.globals)) vi.stubGlobal(name, value);
  const fingers = twoFingers(true);
  const spots = (y: number, trembling = 0) => [600, 640].map((top) => ({ x: 100, y: top + y + Math.round((random() - 0.5) * 2 * trembling) / 2 }));
  glass.wait(Math.floor(random() * 40));
  glass.touch('pointerdown', ...spots(0));
  return {
    ...glass,
    fingers,
    move: (y: number, trembling?: number) => glass.touch('pointermove', ...spots(y, trembling)),
    up: (y: number) => glass.touch('pointerup', ...spots(y)),
  };
}

interface Hand {
  /** How many times in a second the glass looks for the fingers. */
  rate?: number;
  /** The fingers stay for a moment before they leave. */
  rests?: boolean;
  isBusy?: boolean;
  isOlder?: boolean;
}

/** Moves the page once, as a hand does it: faster and faster, and slower again. How far from where it should be it ends, and how far it went back. */
function swipe(seed: number, { rate = 60, rests = true, isBusy = false, isOlder = false }: Hand): { off: number; back: number } {
  const random = randomFrom(seed);
  const busy = isBusy ? () => (random() < 0.3 ? random() * 200 : 0) : undefined;
  const { shown, move, up, wait } = touchGlass(random, { busy, isOlder });
  const way = (random() < 0.5 ? -1 : 1) * (5 + random() * 400);
  const time = 120 + random() * 700;
  let last = 0;
  for (let at = 0; at < time;) {
    const step = Math.max(1, Math.round((1000 / rate) * (0.85 + random() * 0.3)));
    wait(step);
    at += step;
    const part = Math.min(1, at / time);
    const y = Math.round(way * part ** 3 * (part * (6 * part - 15) + 10));
    if (y !== last) move(y, 1);
    last = y;
  }
  wait(rests ? 150 : random() * 20);
  up(last);
  wait(5000);
  const back = Math.max(...shown.slice(1).map((place, index) => (place - shown[index]!) * Math.sign(way)));
  return { off: Math.abs(shown.at(-1)! - (START - way)), back };
}

test.each<[string, Hand]>([
  ['', {}],
  [', with a glass that is twice as quick', { rate: 120 }],
  [', also when the page is busy', { isBusy: true }],
  [', also when the page is busy and Safari is an older one', { isBusy: true, isOlder: true }],
])('on an iPhone the page goes along with two fingers, and never back%s', (_, hand) => {
  for (let seed = 1; seed <= 500; seed++) {
    const { off, back } = swipe(seed, hand);
    expect(off, `seed ${seed}`).toBeLessThan(3);
    expect(back, `seed ${seed}`).toBeLessThan(3);
  }
});

test('when the fingers leave while they still move, the page ends where they were, or a few pixels beside it', () => {
  for (const isBusy of [false, true]) {
    const ways = Array.from({ length: 1000 }, (_, seed) => swipe(seed + 1, { rests: false, isBusy }));
    expect(ways.filter(({ back }) => back > 5)).toEqual([]);
    // Nothing more comes from them that would tell how far the page had been by then.
    expect(ways.filter(({ off }) => off > 5).length).toBeLessThan(20);
    expect(Math.max(...ways.map(({ off }) => off))).toBeLessThan(25);
  }
});

/** Even steps at the usual rate, for whoever of the two moves. */
const steps = (from: number, to: number, step = 8) =>
  Array.from({ length: Math.ceil(Math.abs(to - from) / step) }, (_, index) => from + Math.sign(to - from) * Math.min(Math.abs(to - from), step * (index + 1)));

test('at its end the page waits until the fingers are back where they have left it', () => {
  const { shown, move, up, wait } = touchGlass(randomFrom(1), { start: 100 });
  for (const y of [...steps(0, 300), ...steps(300, 60)]) {
    move(y);
    wait(17);
  }
  wait(200);
  expect(Math.min(...shown)).toBe(0);
  expect(shown.at(-1)).toBe(40);
  up(60);
  wait(200);
  expect(shown.at(-1)).toBe(40);
});

test('when one finger leaves first, the page goes on with the other one, and does not jump', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const { shown, move, fingers, globals, wait } = touchGlass(randomFrom(seed));
    for (const y of steps(0, 160)) {
      move(y);
      wait(17);
    }
    wait(200);
    expect(shown.at(-1)).toBe(START - 160);
    const tell = (type: string, pointerId: number, y: number) => {
      const spot = { clientX: 100, clientY: y, pageX: 100, pageY: y + shown.at(-1)! };
      fingers.hear({ type, pointerId, timeStamp: globals.performance.now(), ...spot });
      wait(100);
    };
    tell('pointerup', 1, 760);
    expect(fingers.areThere()).toBe(true);
    expect(shown.at(-1)).toBe(START - 160);
    tell('pointermove', 2, 810);
    tell('pointerup', 2, 810);
    expect(fingers.areThere()).toBe(false);
    expect(shown.at(-1)).toBe(START - 170);
  }
});

test('as soon as Safari takes the two fingers for itself, the page leaves the rest to it', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const random = randomFrom(seed);
    const { shown, move, up, touch, fingers, wait } = touchGlass(random);
    for (const y of steps(0, 80 + Math.floor(random() * 80))) {
      move(y);
      wait(17);
    }
    touch('pointercancel', { x: 0, y: 0 }, { x: 0, y: 0 });
    // Until it hears of that, the page goes on.
    wait(40);
    expect(fingers.areThere()).toBe(false);
    const count = shown.length;
    move(300);
    up(300);
    wait(500);
    // One more place can have been on its way.
    expect(shown.length).toBeLessThanOrEqual(count + 1);
    expect(shown.at(-1)).toBeGreaterThan(START - 170);
  }
});
