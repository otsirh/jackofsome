import { advance, type History, type HistoryStep } from '@jackofsome/kit';
import { expect, test } from 'vitest';
import { fillIn, type Entry, type Work } from '../src/editor/entry.ts';
import type { FieldValue, Item, Widget } from '../src/engine/types.ts';

const NAME = { id: '1R', field: 'name' } as Widget;
const CITY = { id: '2R', field: 'city' } as Widget;

/** A form that the file brings with this name in it, and somebody who fills it in. */
function openForm(given = '') {
  let history: History<Work> = { past: [], present: { items: [], changes: {} }, future: [] };
  let entry: Entry | null = null;
  const take = (step: HistoryStep<Work>) => void (history = advance(history, step));
  const valueIn = ({ changes }: Work, { field }: Widget) => changes[field] ?? (field === 'name' ? given : '');
  return {
    /** From now on there is this in the field. */
    fill(value: FieldValue, typing?: string, widget = NAME, drop?: object) {
      const steps = {
        present: history.present,
        set: (change: (work: Work) => Work) => take({ kind: 'set', change }),
        replace: (change: (work: Work) => Work) => take({ kind: 'replace', change }),
        undo: () => take({ kind: 'undo' }),
      };
      entry = fillIn(steps, entry, { widget, value, typing, drop }, (work) => valueIn(work, widget));
    },
    /** Drags a part of the name, which is `rest` without it, to another place, where there is `value` then. */
    drag(rest: string, value: string, widget = NAME) {
      const drop = {};
      this.fill(rest, 'deleteByDrag', NAME, drop);
      this.fill(value, 'insertFromDrop', widget, drop);
    },
    /** Types letter by letter after what is there. `<` takes the last one away. */
    type(keys: string, widget = NAME) {
      for (const key of keys) {
        const text = valueIn(history.present, widget) as string;
        if (key === '<') this.fill(text.slice(0, -1), 'deleteContentBackward', widget);
        else this.fill(text + key, 'insertText', widget);
      }
    },
    leave: () => void (entry = null),
    redo: () => take({ kind: 'redo' }),
    place: () => take({ kind: 'set', change: (work) => ({ ...work, items: [...work.items, {} as Item] }) }),
    isTyping: () => entry !== null,
    /** What the field says in each state of the history, from the first one on. The state it is in stands in brackets. */
    steps(widget = NAME) {
      const say = (work: Work) => String(valueIn(work, widget));
      return [...history.past.map(say), `[${say(history.present)}]`, ...history.future.map(say)];
    },
    /** Whether nothing says any more that somebody was here. */
    isUntouched: () => history.past.length + history.future.length + Object.keys(history.present.changes).length === 0,
  };
}

test('a text is one step from its first letter until the field is left', () => {
  const form = openForm();
  form.type('Maria');
  expect(form.steps()).toEqual(['', '[Maria]']);
  form.leave();
  form.type(' Petrova');
  expect(form.steps()).toEqual(['', 'Maria', '[Maria Petrova]']);
});

test('a text goes on as a new step after something else was done, also if the field was not left for it', () => {
  const form = openForm();
  form.type('Maria');
  // On a phone the field keeps the focus when a button is pressed.
  form.place();
  form.type(' Petrova');
  expect(form.steps()).toEqual(['', 'Maria', 'Maria', '[Maria Petrova]']);
});

test('a text that is dragged into another field is a step there', () => {
  const form = openForm();
  form.type('Sofia');
  form.fill('Sofia', 'insertFromDrop', CITY);
  expect(form.steps()).toEqual(['', 'Sofia', '[Sofia]']);
  expect(form.steps(CITY)).toEqual(['', '', '[Sofia]']);
});

test('a text that is dragged from one field into another is one step', () => {
  const form = openForm();
  form.type('Block B');
  form.drag('Block ', 'B', CITY);
  expect(form.steps()).toEqual(['', 'Block B', '[Block ]']);
  expect(form.steps(CITY)).toEqual(['', '', '[B]']);
  // From here on Ctrl+Z is for the page, which has both in one step.
  expect(form.isTyping()).toBe(false);
});

test('a text that is dragged about in its field is one step, and none if the field says the same after it', () => {
  const form = openForm();
  form.type('Maria Petrova');
  form.drag('Maria ', 'PetrovaMaria ');
  expect(form.steps()).toEqual(['', 'Maria Petrova', '[PetrovaMaria ]']);

  const same = openForm('11');
  same.drag('1', '11');
  expect(same.isUntouched()).toBe(true);
});

test('a text that is dragged out of the window is a step, and what is dragged in later is another one', () => {
  const form = openForm();
  form.type('Maria Petrova');
  form.fill('Maria', 'deleteByDrag');
  form.fill('Sofia', 'insertFromDrop', CITY);
  expect(form.steps()).toEqual(['', 'Maria Petrova', 'Maria', '[Maria]']);
  expect(form.steps(CITY)).toEqual(['', '', '', '[Sofia]']);
});

test('a slip that is put right is no step', () => {
  const form = openForm();
  form.type('Marri<<ia Petrof<<ova');
  expect(form.steps()).toEqual(['', '[Maria Petrova]']);
});

test('a text that is back where it began leaves nothing behind, and can go on', () => {
  const form = openForm('Sofia');
  form.type('!<');
  expect(form.isUntouched()).toBe(true);
  // The browser still has the letter, so Ctrl+Z goes on being for the field.
  expect(form.isTyping()).toBe(true);
  form.type(' 1000');
  expect(form.steps()).toEqual(['Sofia', '[Sofia 1000]']);
});

test('what was cleared or written over right after it was typed is a step, and can be had back', () => {
  const selected = openForm();
  selected.type('Maria');
  selected.fill('', 'deleteContentBackward');
  expect(selected.steps()).toEqual(['', 'Maria', '[]']);
  // From there on it is one step again.
  selected.type('Petar');
  expect(selected.steps()).toEqual(['', 'Maria', '[Petar]']);

  const held = openForm();
  held.type(`The lift is broken${'<'.repeat(18)}`);
  expect(held.steps()).toEqual(['', 'The lift is broken', '[]']);

  const over = openForm();
  over.type('The lift is broken');
  over.fill('x', 'insertText');
  over.type('yz');
  expect(over.steps()).toEqual(['', 'The lift is broken', '[xyz]']);

  // An answer that was there before is a step already.
  const before = openForm('The lift is broken');
  before.type('<'.repeat(18));
  before.type('No');
  expect(before.steps()).toEqual(['The lift is broken', '[No]']);
});

test('an input method and the spelling of a phone change their own words, and that is no step', () => {
  const form = openForm();
  for (const text of ['と', 'とうきょう', '東京', '', '']) form.fill(text, 'insertCompositionText');
  expect(form.isUntouched()).toBe(true);
  form.type('Plovdiv, Plovdivska obslat');
  form.fill('Plovdiv, Пловдивска област', 'insertReplacementText');
  expect(form.steps()).toEqual(['', '[Plovdiv, Пловдивска област]']);
});

test('the undo of the browser goes back within a text, and at its start it has become Undo for the whole step', () => {
  const form = openForm();
  form.type('Maria');
  form.leave();
  form.type(' P');
  form.fill('Maria Petrova-Ivanova', 'insertFromPaste');
  form.fill('Maria P', 'historyUndo');
  expect(form.steps()).toEqual(['', 'Maria', '[Maria P]']);
  form.fill('Maria Petrova-Ivanova', 'historyRedo');
  form.fill('Maria P', 'historyUndo');
  form.fill('Maria', 'historyUndo');
  expect(form.steps()).toEqual(['', '[Maria]', 'Maria Petrova-Ivanova']);
  expect(form.isTyping()).toBe(false);
  form.redo();
  expect(form.steps()).toEqual(['', 'Maria', '[Maria Petrova-Ivanova]']);
});

test('the undo of the browser goes back to a text that is shorter than at the start, if it was that short', () => {
  for (const [keys, text] of [['<', 'Sofi'], ['<<', 'Sof']] as const) {
    const form = openForm('Sofia');
    form.type(`${keys}xyz`);
    form.fill(text, 'historyUndo');
    expect(form.steps()).toEqual(['Sofia', `[${text}]`]);
  }
});

test('the undo of the browser brings back a part that was deleted, and Redo takes it away again', () => {
  const form = openForm();
  form.type('Maria Petrova');
  form.fill('Maria', 'deleteWordBackward');
  form.fill('Maria Petrova', 'historyUndo');
  expect(form.steps()).toEqual(['', '[Maria Petrova]', 'Maria']);
});

test('the undo of Firefox goes further than the step, and takes back no more than that all the same', () => {
  const form = openForm();
  form.type('Maria');
  form.place();
  form.leave();
  form.type(' Petrova');
  form.fill('', 'historyUndo');
  expect(form.steps()).toEqual(['', 'Maria', '[Maria]', 'Maria Petrova']);
});

test('a choice is a step, and the options that the keys go past are none', () => {
  const form = openForm();
  form.fill(['Sofia'], undefined, CITY);
  form.fill(['Varna'], undefined, CITY);
  for (const city of ['Vidin', 'Veliko Tarnovo', 'Vratsa']) form.fill([city], 'key', CITY);
  form.fill(['Ruse'], undefined, CITY);
  expect(form.steps(CITY)).toEqual(['', 'Sofia', 'Varna', 'Vratsa', '[Ruse]']);
});

test('so it is in a list that other texts can be written into as well, and what is written there is a step', () => {
  const form = openForm();
  form.type('Burgas', CITY);
  form.leave();
  // None of these has a letter of the next one. In a text that would be one long answer after the other, all of them lost.
  for (const city of ['Veliko Tarnovo', 'Shumshumshum', 'Pleplepleple']) form.fill(city, 'key', CITY);
  form.leave();
  form.fill('Vidin', undefined, CITY);
  expect(form.steps(CITY)).toEqual(['', 'Burgas', 'Pleplepleple', '[Vidin]']);
});
