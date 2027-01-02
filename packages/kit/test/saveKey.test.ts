import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { saveWithKey } from '../src/saveKey.ts';

// What the key does in a real page is in `save-key.spec.ts` of the shell. Here is what would show there only now and then.

/** What is to be done once whatever is held has been let go. Null while nothing is held. */
let whenUp: (() => void)[] | null;
vi.mock('../src/atWork.ts', () => ({ whenLetGo: (act: () => void) => (whenUp ? whenUp.push(act) : act()) }));

let isDialogOpen: boolean;
const click = vi.fn();

beforeEach(() => {
  [whenUp, isDialogOpen] = [null, false];
  click.mockClear();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', {
    querySelector: (what: string) => (what.startsWith('dialog') ? (isDialogOpen ? {} : null) : { click }),
  });
  saveWithKey();
});
afterEach(() => void vi.unstubAllGlobals());

/** Presses the key, and says whether the page has kept it from the browser. */
function press(): boolean {
  const keys = { key: 's', code: 'KeyS', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, repeat: false };
  return !window.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), keys));
}
function letGo(): void {
  const acts = whenUp!;
  whenUp = null;
  for (const act of acts) act();
}

test('pressed several times while something is held, it presses the button once, and once more the next time', () => {
  whenUp = [];
  expect([press(), press(), press()]).toEqual([true, true, true]);
  expect(click).not.toHaveBeenCalled();
  letGo();
  expect(click).toHaveBeenCalledTimes(1);
  press();
  expect(click).toHaveBeenCalledTimes(2);
});

test('pressed in a dialog it does nothing, also if that has gone by the time the hand is lifted', () => {
  [whenUp, isDialogOpen] = [[], true];
  expect(press()).toBe(true);
  isDialogOpen = false;
  letGo();
  expect(click).not.toHaveBeenCalled();
});

test('nor does it if a dialog has come before the hand is lifted', () => {
  whenUp = [];
  press();
  isDialogOpen = true;
  letGo();
  expect(click).not.toHaveBeenCalled();
});
