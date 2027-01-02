import { beforeEach, describe, expect, test, vi } from 'vitest';

let kit: typeof import('../src/atWork.ts');
const act = vi.fn();

beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal('window', new EventTarget());
  // No dialog is open.
  vi.stubGlobal('document', { documentElement: SCROLLBAR, querySelector: () => null });
  // What was going on in one test is not remembered in the next.
  vi.resetModules();
  kit = await import('../src/atWork.ts');
  kit.watchHands();
  return () => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  };
});
const wait = (milliseconds: number) => vi.advanceTimersByTime(milliseconds);

const PAGE = { closest: () => null };
const TEXT_BOX = { ...PAGE, tagName: 'TEXTAREA' };
const DOWNLOAD = { closest: () => DOWNLOAD };
/** The button right before the one that stands out, such as "Copy" in annotate. */
const COPY = { closest: (selector: string) => (selector === '.btn' ? COPY : null), nextElementSibling: { matches: () => true } };
/** Such as "Bring back the whole image" in annotate, which is no notice. */
const IN_A_MESSAGE = { closest: (selector: string) => (selector === '.notices' ? IN_A_MESSAGE : null) };
/** On the scrollbar of the window a press belongs to the root of the page. */
const SCROLLBAR = { closest: () => null };
/** Such as the one for the format in resize. The system draws what opens. */
const LIST = { closest: (selector: string) => (selector === 'select' ? LIST : null) };

/** The page hears of it, in the way that browsers tell. */
function tell(type: string, details: Record<string, unknown> = {}): void {
  const event = new Event(type);
  const all = { target: PAGE, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1, ...details };
  for (const [name, value] of Object.entries(all)) Object.defineProperty(event, name, { value });
  window.dispatchEvent(event);
}
const click = (target: object) => {
  tell('pointerdown', { target });
  tell('pointerup', { target, buttons: 0 });
  tell('click', { target });
};
const files = (count: number) => ({ dataTransfer: { files: { length: count } } });

describe('whoever has asked for something is at work again', () => {
  beforeEach(() => {
    click(PAGE);
    expect(kit.isAtWork()).toBe(true);
    click(DOWNLOAD);
    expect(kit.isAtWork()).toBe(false);
  });

  test.each([
    ['presses anything else', 'pointerdown', {}],
    ['writes', 'keydown', { key: 'a' }],
    ['copies what is written', 'keydown', { key: 'c', metaKey: true, target: TEXT_BOX }],
    ['scrolls with a wheel', 'wheel', {}],
    ['scrolls with a finger', 'touchmove', {}],
    ['takes the scrollbar', 'pointerdown', { target: SCROLLBAR }],
  ])('once the person %s', (_, type, details) => {
    tell(type, details);
    expect(kit.isAtWork()).toBe(true);
  });

  test.each([
    ['moves the mouse', 'pointermove', { buttons: 0 }],
    ['goes to another window', 'keydown', { key: 'Meta' }],
    ['still holds the key that pressed the button', 'keydown', { key: 'Enter', repeat: true }],
    ['sees the page move by itself', 'scroll', {}],
  ])('but not because the person %s', (_, type, details) => {
    tell(type, details);
    expect(kit.isAtWork()).toBe(false);
  });
});

test.each([
  ['the button', [['keydown', { key: 'Enter', target: DOWNLOAD }], ['click', { target: DOWNLOAD }]]],
  ['the button before it', [['keydown', { key: 'Enter', target: COPY }], ['click', { target: COPY }]]],
  ['a menu', [['keydown', { key: 'ArrowDown', target: DOWNLOAD }], ['change', { target: DOWNLOAD }]]],
  ['a shortcut', [['keydown', { key: 'c', ctrlKey: true }]]],
  // The button may be off by then, because it was pressed already, and tell of no click any more.
  ['the one that saves, wherever the focus is', [['keydown', { key: 's', ctrlKey: true, target: TEXT_BOX }]]],
] as const)('the keyboard asks for something as well, with %s', (_, events) => {
  tell('keydown', { key: 'Tab' });
  expect(kit.isAtWork()).toBe(true);
  for (const [type, details] of events) tell(type, details);
  expect(kit.isAtWork()).toBe(false);
});

test('a second press on a button that is switched off by then is still a wait for the same thing', () => {
  click(DOWNLOAD);
  tell('pointerdown', { target: DOWNLOAD });
  expect(kit.isAtWork()).toBe(false);
});

test('new files are something to wait for, and dropped text is not', () => {
  click(PAGE);
  tell('drop', files(0));
  expect(kit.isAtWork()).toBe(true);
  tell('drop', files(1));
  expect(kit.isAtWork()).toBe(false);
});

describe('what has to wait until all is let go', () => {
  const press = (pointerId = 1, pointerType = 'mouse', isPrimary = true) => tell('pointerdown', { pointerId, pointerType, isPrimary });
  /** Only then has the click come that belongs to it. */
  const isDone = () => {
    expect(act).not.toHaveBeenCalled();
    wait(100);
    return act.mock.calls.length === 1;
  };

  test('is done at once if nothing is held', () => {
    kit.whenLetGo(act);
    expect(act).toHaveBeenCalledOnce();
  });

  test('is done after the click', () => {
    press();
    kit.whenLetGo(act);
    wait(5000);
    tell('pointerup', { buttons: 0 });
    expect(isDone()).toBe(true);
  });

  test('waits for the last finger', () => {
    press(1, 'touch');
    press(2, 'touch', false);
    kit.whenLetGo(act);
    tell('pointerup', { pointerId: 1, pointerType: 'touch', buttons: 0 });
    expect(isDone()).toBe(false);
    tell('pointerup', { pointerId: 2, pointerType: 'touch', buttons: 0 });
    expect(isDone()).toBe(true);
  });

  test('waits for a finger that scrolls, although the browser has taken it from the page', () => {
    press(1, 'touch');
    kit.whenLetGo(act);
    tell('pointercancel', { pointerType: 'touch', buttons: 0 });
    expect(isDone()).toBe(false);
    tell('touchend', { touches: [] });
    expect(isDone()).toBe(true);
  });

  test('does not wait for ever for a finger of which nothing more is heard', () => {
    press(1, 'touch');
    kit.whenLetGo(act);
    press(2, 'touch');
    tell('pointerup', { pointerId: 2, pointerType: 'touch', buttons: 0 });
    expect(isDone()).toBe(true);
  });

  // An iPhone tells of the press on the cursor in a text box, and of nothing after it but what comes of its menu.
  test.each([
    ['a word is selected', 'mouseup'], ['something is typed', 'keydown'], ['a word is put there', 'beforeinput'],
    ['something is copied', 'copy'], ['something is pasted', 'paste'],
  ])('does not wait for ever for a finger that the system has kept to itself, once %s there', (_, type) => {
    tell('pointerdown', { target: TEXT_BOX, pointerType: 'touch' });
    kit.whenLetGo(act);
    tell(type, { target: PAGE });
    expect(isDone()).toBe(false);
    tell(type, { target: TEXT_BOX });
    expect(isDone()).toBe(true);
  });

  test('waits for a palm and for the mouse, also while something is typed', () => {
    press(1, 'touch');
    tell('pointerdown', { target: TEXT_BOX, pointerId: 2 });
    kit.whenLetGo(act);
    tell('keydown', { target: TEXT_BOX, key: 'a' });
    expect(isDone()).toBe(false);
    tell('pointerup', { target: TEXT_BOX, pointerId: 2, buttons: 0 });
    expect(isDone()).toBe(false);
    tell('touchend', { touches: [] });
    expect(isDone()).toBe(true);
  });

  test('does not wait for ever for a button that was let go where the page could not see it', () => {
    press();
    kit.whenLetGo(act);
    tell('pointermove', { buttons: 0 });
    expect(isDone()).toBe(true);
  });

  test.each([['asks for something', DOWNLOAD], ['belongs to a message', IN_A_MESSAGE]])('no longer waits for a palm once a button is pressed that %s', (_, target) => {
    press(1, 'touch');
    kit.whenLetGo(act);
    const pen = { target, pointerId: 2, pointerType: 'pen' };
    tell('pointerdown', pen);
    tell('pointerup', { ...pen, buttons: 0 });
    expect(act).not.toHaveBeenCalled();
    tell('click', pen);
    expect(act).toHaveBeenCalledOnce();
    // Whatever is pressed next counts again, and the palm does not, although it is still there.
    act.mockClear();
    press(2, 'pen');
    kit.whenLetGo(act);
    tell('pointerup', { pointerId: 2, pointerType: 'pen', buttons: 0 });
    expect(isDone()).toBe(true);
  });

  test.each([
    ['on the scrollbar', { target: SCROLLBAR }], ['on a list that opens', { target: LIST }],
    ['with the right button', { button: 2 }], ['on a button that asks for it', { target: DOWNLOAD }],
  ])('does not wait for a press %s', (_, details) => {
    tell('pointerdown', details);
    kit.whenLetGo(act);
    expect(act).toHaveBeenCalledOnce();
  });
});

/** What the browsers make up when a screen reader presses a button: README, "For somebody who does not see the screen". */
const READERS = {
  Chromium: () => {
    tell('pointerdown');
    tell('mousedown', { detail: 0 });
    tell('pointerup', { buttons: 0 });
  },
  Firefox: () => tell('mousedown', { detail: 1, buttons: 0 }),
};
const HANDS = {
  'a mouse': () => {
    tell('pointerdown');
    tell('mousedown', { detail: 1 });
    tell('pointerup', { buttons: 0 });
  },
  'a finger': () => {
    tell('pointerdown', { pointerType: 'touch' });
    tell('pointerup', { pointerType: 'touch', buttons: 0 });
    tell('mousedown', { detail: 1 });
  },
};

describe('a screen reader that presses something is no hand', () => {
  beforeEach(() => void kit.onHand(act));

  test.each(Object.entries(READERS))('in %s', (_, press) => {
    press();
    expect(act).not.toHaveBeenCalled();
    expect(kit.isPressByHand({ detail: 1 })).toBe(false);
  });

  test.each(Object.entries(HANDS))('and %s is one, before it and after it', (_, press) => {
    for (const reader of Object.values(READERS)) {
      act.mockClear();
      press();
      expect(act).toHaveBeenCalled();
      expect(kit.isPressByHand({ detail: 1 })).toBe(true);
      tell('click', { detail: 1 });
      reader();
      expect(kit.isPressByHand({ detail: 1 })).toBe(false);
    }
    // A key makes a click of its own, and nobody counts that.
    press();
    expect(kit.isPressByHand({ detail: 0 })).toBe(false);
  });

  test('also if the page has kept the browser from telling of the mouse before that', () => {
    tell('pointerdown');
    tell('pointerup', { buttons: 0 });
    tell('click', { detail: 1 });
    READERS.Firefox();
    expect(kit.isPressByHand({ detail: 1 })).toBe(false);
  });

  test('and who no longer asks is not told any more', () => {
    const late = vi.fn();
    kit.onHand(late)();
    HANDS['a mouse']();
    expect(late).not.toHaveBeenCalled();
  });
});
