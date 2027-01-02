import { beforeEach, describe, expect, test, vi } from 'vitest';

type SecondPress = typeof import('../src/secondPress.ts');
let focusLedOn: SecondPress['focusLedOn'];
let nothingPressed: SecondPress['nothingPressed'];
let isSecondPress: SecondPress['isSecondPress'];

/** What is on the screen: buttons side by side, each as wide as this many pixels. */
let screen: Record<number, unknown>;
const WIDTH = 40;
let focused: unknown;

beforeEach(async () => {
  vi.useFakeTimers();
  screen = {};
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', {
    elementFromPoint: (x: number) => screen[Math.floor(x / WIDTH)] ?? null,
    get activeElement() {
      return focused;
    },
  });
  // What was pressed in one test is not remembered in the next.
  vi.resetModules();
  const module = await import('../src/secondPress.ts');
  module.ignoreSecondPress();
  ({ focusLedOn, nothingPressed, isSecondPress } = module);
  return () => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  };
});
const wait = (milliseconds: number) => vi.advanceTimersByTime(milliseconds);

/** A new button comes to this place, whatever was there before. One that is there `once` says so of itself. */
function button(place = 0, once = false): unknown {
  const element = { closest: () => element, matches: () => once, contains: (other: unknown) => other === element, blur: () => (focused = null) };
  return (screen[place] = element);
}

/** The page hears of it, in the way that browsers tell. Returns whether it counts. */
function tell(type: string, details: Record<string, unknown>): boolean {
  const event = new Event(type, { cancelable: true });
  const all = { isTrusted: true, timeStamp: performance.now(), ...details };
  for (const [name, value] of Object.entries(all)) Object.defineProperty(event, name, { value });
  window.dispatchEvent(event);
  return !event.defaultPrevented;
}
/**
 * Clicks in the middle of a place, or some pixels beside it. A button gets the focus from that. The browser says how many
 * clicks came quickly one after another.
 */
const click = (place = 0, detail = 1, beside = 0) => {
  const clientX = (place + 0.5) * WIDTH + beside;
  focused = screen[Math.floor(clientX / WIDTH)] ?? null;
  return tell('click', { target: focused ?? { closest: () => null }, detail, clientX, clientY: 0 });
};
/** Presses what has the focus. That is a click as well, but one that nobody counts, and that is in no place. */
const pressKey = (key = 'Enter', repeat = false) => {
  tell('keydown', { key, repeat });
  return tell('click', { target: focused, detail: 0, clientX: 0, clientY: 0 });
};
/** The page takes the focus somewhere else by itself. */
const leadTo = (element: unknown) => {
  focused = element;
  focusLedOn();
};

/** Clicks the first of many bins, and when that one goes, the next one comes to its place. Returns how many are gone in the end. */
function clickBins(times: number, gap: number, detail: (time: number) => number): number {
  let gone = 0;
  button();
  for (let time = 1; time <= times; time++) {
    if (click(0, detail(time))) {
      gone++;
      button();
    }
    wait(gap);
  }
  return gone;
}
/** The clicks of a mouse are counted, as long as they come quickly enough. */
const mouse = (time: number) => time;
/** Those of a finger are not, and when a mouse moves a little in between, the count starts anew. */
const finger = () => 1;

describe('of two quick presses only the first one counts, if something else has come to that place', () => {
  test('with a mouse, however slowly the system lets a double click be made', () => {
    for (const gap of [0, 100, 250, 400, 500, 900, 3000]) {
      expect(clickBins(2, gap, mouse), `${gap} ms`).toBe(1);
      wait(5000);
    }
  });

  test('with a mouse, while a key such as Shift is held down, which repeats itself on some systems', () => {
    button();
    expect(click()).toBe(true);
    button();
    tell('keydown', { key: 'Shift', repeat: true });
    expect(click(0, 2)).toBe(false);
    wait(500);
    tell('keydown', { key: 'Shift', repeat: true });
    expect(click()).toBe(true);
  });

  test('with a finger', () => {
    for (const gap of [0, 100, 250, 400, 490]) {
      expect(clickBins(2, gap, finger), `${gap} ms`).toBe(1);
      wait(5000);
    }
  });

  test('with a hand that shakes, and meets what is beside it', () => {
    // From the middle of one button to the middle of the next one it is as far as they are wide. That is meant.
    for (const [beside, counts] of [[-30, false], [15, false], [30, false], [WIDTH, true]] as const) {
      button();
      expect(click()).toBe(true);
      // The next page has all its buttons in the same places.
      for (const place of [-1, 0, 1, 2]) button(place);
      wait(200);
      expect(click(0, 1, beside), `${beside} px`).toBe(counts);
      wait(5000);
    }
  });

  test('with a key, if the page has taken the focus there, at once or after some work', () => {
    for (const [key, work] of [['Enter', 0], [' ', 3000]] as const) {
      focused = button();
      expect(pressKey(key)).toBe(true);
      wait(work);
      const next = button();
      leadTo(next);
      wait(200);
      expect(pressKey(key)).toBe(false);
      expect(focused).toBe(next);
      wait(400);
      expect(pressKey(key)).toBe(true);
      wait(5000);
    }
  });

  test('with a key also if the page has taken the focus to a text box, where the key would write something', () => {
    const box = { matches: (selector: string) => selector.includes('textarea') };
    const type = (key: string, repeat = false) => tell('keydown', { key, repeat, target: box });
    /** What comes of it if the key is held down for so long that it repeats itself. */
    const hold = (key: string) => [type(key), ...[500, 30, 30, 600].map((pause) => {
      wait(pause);
      return type(key, true);
    })];
    for (const key of ['Enter', ' ']) {
      focused = button();
      expect(pressKey(key)).toBe(true);
      leadTo(box);
      wait(200);
      expect(hold(key)).toEqual([false, false, false, false, false]);
      wait(600);
      // Now it is meant, and so is every line that comes of it.
      expect(hold(key)).toEqual([true, true, true, true, true]);
      wait(5000);
    }
    // Whoever holds a key down until it repeats itself has seen it by then, and means the next press.
    focused = button();
    expect(pressKey()).toBe(true);
    leadTo(box);
    expect(type('Enter', true)).toBe(false);
    wait(50);
    expect(hold('Enter')).toEqual([true, true, true, true, true]);
    wait(5000);
    // Whoever has begun to write there has seen it too.
    focused = button();
    expect(pressKey()).toBe(true);
    leadTo(box);
    expect(['a', ' ', 'Enter'].map((key) => type(key))).toEqual([true, true, true]);
    // And whoever has used a mouse does not press a key by mistake.
    button();
    expect(click()).toBe(true);
    leadTo(box);
    expect(hold('Enter')).toEqual([true, true, true, true, true]);
  });

  test('also if that is no button, but a page on which a click puts something', () => {
    button();
    expect(click()).toBe(true);
    screen = {};
    expect(click(0, 2)).toBe(false);
  });

  test('and the space bar is left to scrolling the page', () => {
    button();
    expect(click()).toBe(true);
    button();
    expect(click(0, 2)).toBe(false);
    expect(focused).toBe(null);
  });

  test('also if it takes the page long to show anything, and a person presses again because nothing happens', () => {
    const later = setTimeout;
    vi.stubGlobal('setTimeout', (act: () => void) => later(act, 2000));
    button();
    expect(click()).toBe(true);
    button();
    wait(1500);
    expect(click()).toBe(false);
    wait(900);
    expect(click()).toBe(false);
    wait(200);
    expect(click()).toBe(true);
  });
});

describe('whoever goes on pressing on purpose gets on', () => {
  test('in the same place by two in a second', () => {
    for (const detail of [mouse, finger]) {
      expect(clickBins(10, 100, detail)).toBe(2);
      wait(5000);
    }
    // With a moment to look in between, every time.
    expect(clickBins(5, 520, finger)).toBe(5);
  });

  test('and two double clicks are two', () => {
    button();
    const counts = [0, 150, 400, 150].map((pause, index) => {
      wait(pause);
      const counted = click(0, mouse(index + 1));
      if (counted) button();
      return counted;
    });
    expect(counts).toEqual([true, false, true, false]);
  });

  test('and on a button that is still there every press counts, and on the one beside it as well', () => {
    const buttons = [button(0), button(1)];
    for (let time = 1; time <= 6; time++) {
      expect(click(0, time)).toBe(true);
      expect(click(1, 1, -15)).toBe(true);
      for (const which of buttons) {
        focused = which;
        expect(pressKey()).toBe(true);
        expect(pressKey()).toBe(true);
      }
    }
  });

  test('and with the keyboard also on what the page has not led to', () => {
    const [first, second, third] = [button(0), button(1), button(2)];
    focused = first;
    expect(pressKey()).toBe(true);
    leadTo(second);
    // A program does this, and a screen reader.
    focused = third;
    expect(pressKey()).toBe(true);
    leadTo(first);
    tell('keydown', { key: 'Tab' });
    expect(pressKey()).toBe(true);
    // This is no button, but a check box, and the page has led nowhere.
    focused = { closest: () => null };
    expect(pressKey()).toBe(true);
  });

  test('and with a key right after the mouse, or with the mouse right after a key', () => {
    focused = button(0, true);
    expect(click()).toBe(true);
    expect(pressKey()).toBe(true);

    focused = button();
    expect(pressKey()).toBe(true);
    leadTo(button());
    expect(click()).toBe(true);

    wait(5000);
    button(0, true);
    expect(click()).toBe(true);
    // It has opened a dialog, and this closes it.
    tell('keydown', { key: 'Escape' });
    focusLedOn();
    expect(click()).toBe(true);
  });
});

describe('a button that says so', () => {
  test('takes one of two presses', () => {
    const once = button(0, true);
    focused = once;
    for (const press of [(time: number) => click(0, mouse(time)), () => click(0, finger()), () => pressKey()]) {
      const counts = [1, 2, 3, 4].map((time) => {
        const counted = press(time);
        expect(focused).toBe(once);
        wait(200);
        return counted;
      });
      expect(counts).toEqual([true, false, false, true]);
      wait(5000);
    }
  });

  test('takes no more while Enter is held down', () => {
    focused = button(0, true);
    expect(pressKey()).toBe(true);
    // How soon a key repeats itself is set in the system.
    wait(1000);
    for (let more = 0; more < 40; more++) {
      expect(pressKey('Enter', true)).toBe(false);
      wait(30);
    }
    wait(500);
    expect(pressKey()).toBe(true);
  });
});

test('one that opens the file picker of the browser takes one of two presses too', () => {
  const label = button();
  const field = { type: 'file', closest: () => label };
  // The page presses the field. If the button is a label, the browser does, and not every one says then that it was a mouse.
  for (const pressed of [{ isTrusted: false, detail: 0 }, { detail: 1 }, { detail: 0 }]) {
    const open = () => tell('click', { target: field, clientX: WIDTH / 2, clientY: 0, ...pressed });
    expect(click()).toBe(true);
    expect(open()).toBe(true);
    wait(200);
    expect(click(0, 2)).toBe(false);
    wait(400);
    expect(click()).toBe(true);
    expect(open()).toBe(true);
    wait(5000);
  }
});

test('what the page presses by itself always counts, and is no press of its own', () => {
  // A link to a finished file, for one. An extension of the browser may even click on the document itself, which is no element.
  const pressByItself = () => {
    for (const target of [button(1), {}]) expect(tell('click', { target, detail: 0, isTrusted: false })).toBe(true);
  };
  button();
  expect(click()).toBe(true);
  pressByItself();
  expect(click(0, 2)).toBe(true);
  pressByItself();
  button();
  expect(click(0, 3)).toBe(false);
});

test('after a click that has pressed nothing, such as the one at the end of a drag, the next one is the first', () => {
  button(0, true);
  expect(click()).toBe(true);
  nothingPressed();
  wait(150);
  expect(click()).toBe(true);
  wait(150);
  expect(click(0, 2)).toBe(false);
});

test('what acts as soon as it is pressed can ask whether a button has just gone from there', () => {
  const press = (place: number) => isSecondPress({ detail: 0, timeStamp: performance.now(), clientX: (place + 0.5) * WIDTH, clientY: 0 } as PointerEvent);
  expect(press(0)).toBe(false);
  button(0);
  click(0);
  wait(100);
  // The button is still there, and then something beside it is meant.
  expect(press(0)).toBe(false);
  screen = {};
  expect(press(0)).toBe(true);
  expect(press(2)).toBe(false);
  wait(500);
  expect(press(0)).toBe(false);
});

test('a screen reader presses as a key does, although the browser makes up a mouse for it, and keeps the focus where it was led to', async () => {
  (await import('../src/atWork.ts')).watchHands();
  const press = () => {
    tell('pointerdown', { target: focused, pointerType: 'mouse', button: 0 });
    tell('mousedown', { target: focused, detail: 0 });
    return tell('click', { target: focused, detail: 1, clientX: WIDTH / 2, clientY: 0 });
  };
  focused = button();
  expect(press()).toBe(true);
  // The first of many bins has gone, and the next one is there now.
  const next = button();
  leadTo(next);
  wait(100);
  expect(press()).toBe(false);
  expect(focused).toBe(next);
  wait(500);
  expect(press()).toBe(true);
});
