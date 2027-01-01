import type { ChangeEvent, ClipboardEvent, CompositionEvent } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { typed } from '../src/typed.ts';

afterEach(() => void vi.unstubAllGlobals());

test('a box is cleaned after every change, but not while a text that is dragged about in it is out of it', () => {
  const told: unknown[][] = [];
  const box = { value: 'Sofia\u200c', selectionStart: 6, setSelectionRange() {} };
  const { onChange } = typed((text) => text.replaceAll('\u200c', ''), (...change) => told.push(change));
  const change = (inputType: string) => onChange({ target: box, nativeEvent: { inputType } } as unknown as ChangeEvent<HTMLInputElement>);
  change('deleteByDrag');
  expect(box.value).toBe('Sofia\u200c');
  box.value = '1000 Sofia\u200c';
  change('insertFromDrop');
  expect(box.value).toBe('1000 Sofia');
  expect(told).toEqual([['Sofia\u200c', 'deleteByDrag', false], ['1000 Sofia', 'insertFromDrop', true]]);
});

describe('a box that has room for so much, and the page says for how much', () => {
  const boxWith = (value: string, cursor: number) => ({
    value, selectionStart: cursor, selectionEnd: cursor,
    setSelectionRange(start: number, end: number) { [this.selectionStart, this.selectionEnd] = [start, end]; },
  });
  /** Three letters, and what was there before stays. */
  const keep = (known: string) => (text: string, cursor: number, before = known): [string, string] =>
    [text.slice(0, Math.max(0, cursor - Math.max(0, text.length - Math.max(3, before.length)))), text.slice(cursor)];
  const clean = (text: string) => text.replaceAll('\u200c', '');

  test('loses what was written before the cursor, and not what stands behind it', () => {
    const told: unknown[][] = [];
    const box = boxWith('So\u200cfia', 4);
    typed(clean, (...change) => told.push(change), keep('Sia')).onChange({ target: box, nativeEvent: { inputType: 'insertText' } } as unknown as ChangeEvent<HTMLInputElement>);
    expect(box).toMatchObject({ value: 'Sia', selectionStart: 1, selectionEnd: 1 });
    expect(told).toEqual([['Sia', 'insertText', true]]);
  });

  test('takes of a pasted text only what it has room for, and leaves that to the browser, which can take it back', () => {
    const insert = vi.fn((..._: unknown[]) => true);
    vi.stubGlobal('document', { execCommand: insert });
    const paste = (box: object, text: string) => {
      const event = { clipboardData: { getData: () => text }, currentTarget: box, preventDefault: vi.fn() };
      typed(clean, () => {}, keep('Sofa')).onPaste(event as unknown as ClipboardEvent<HTMLInputElement>);
      return event.preventDefault.mock.calls.length > 0;
    };
    // One letter is selected, and there is room for one in its place.
    expect(paste({ value: 'Sofa', selectionStart: 2, selectionEnd: 3 }, 'phi\u200ca')).toBe(true);
    expect(insert.mock.lastCall).toEqual(['insertText', false, 'p']);
    // All of this has room, and the browser does it by itself.
    expect(paste({ value: 'Sofa', selectionStart: 0, selectionEnd: 4 }, 'Rila')).toBe(false);
    expect(insert).toHaveBeenCalledTimes(1);
  });

  test('has all that an input method suggests, until that is accepted', () => {
    const told: unknown[][] = [];
    const box = boxWith('So', 2);
    // By then the page knows of the letters that are only suggested.
    const now = () => typed(clean, (...change) => told.push(change), keep(box.value));
    const event = { currentTarget: box } as unknown as CompositionEvent<HTMLInputElement>;
    now().onCompositionStart(event);
    Object.assign(box, boxWith('Sofia', 5));
    now().onChange({ target: box, nativeEvent: { inputType: 'insertCompositionText' } } as unknown as ChangeEvent<HTMLInputElement>);
    now().onCompositionEnd(event);
    expect(told).toEqual([['Sofia', 'insertCompositionText', false], ['Sof', 'insertFromComposition', true]]);
  });
});
