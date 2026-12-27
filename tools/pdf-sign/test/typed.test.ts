import type { ChangeEvent } from 'react';
import { expect, test } from 'vitest';
import { typed } from '../src/editor/typed.ts';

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
