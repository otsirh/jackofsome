import { createElement, type ChangeEvent, type DragEvent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { afterChange, inBox, opened, useLineEnds } from '../src/lineEnds.ts';

/** What the box holds, one change after the other, and what is handed over at the end. */
const edit = (file: string, ...typed: string[]) => typed.reduce((text, now) => afterChange(text, now), opened(file)).text;

test.each([
  ['a letter typed', 'one\r\ntwo\r\n', 'one\ntwox\n', 'one\r\ntwox\r\n'],
  ['a letter deleted', 'one\r\ntwo\r\n', 'one\nto\n', 'one\r\nto\r\n'],
  ['a line typed at the start', 'one\r\ntwo\r\n', 'zero\none\ntwo\n', 'zero\r\none\r\ntwo\r\n'],
  ['a line typed in the middle', 'one\r\ntwo\r\n', 'one\nand\ntwo\n', 'one\r\nand\r\ntwo\r\n'],
  ['a line typed at the end', 'one\r\ntwo\r\n', 'one\ntwo\nthree\n', 'one\r\ntwo\r\nthree\r\n'],
  ['a line cut in two', 'one\r\ntwo\r\n', 'o\nne\ntwo\n', 'o\r\nne\r\ntwo\r\n'],
  ['two lines joined', 'one\r\ntwo\r\n', 'onetwo\n', 'onetwo\r\n'],
  ['the first line deleted', 'one\r\ntwo\r\n', 'two\n', 'two\r\n'],
  ['the last line end deleted', 'one\r\ntwo\r\n', 'one\ntwo', 'one\r\ntwo'],
  ['lines pasted over others', 'one\r\ntwo\r\nthree', 'one\n2\n2\nthree', 'one\r\n2\r\n2\r\nthree'],
  ['a file from an old Mac', 'one\rtwo\r', 'one\nand\ntwo\n', 'one\rand\rtwo\r'],
  ['a file from a Mac or Linux', 'one\ntwo\n', 'one\nand\ntwo\n', 'one\nand\ntwo\n'],
])('the lines end as they do in the file: %s', (_, file, typed, text) => {
  expect(edit(file, typed)).toBe(text);
  // Typed and taken away, or deleted and typed again, as Undo does it too.
  expect(edit(file, typed, inBox(file))).toBe(file);
});

test.each([
  ['a letter typed', 'one\ntwox\nthree\nfour\n', 'one\r\ntwox\nthree\rfour\r\n'],
  ['a line typed at the start', 'zero\none\ntwo\nthree\nfour\n', 'zero\r\none\r\ntwo\nthree\rfour\r\n'],
  ['a line typed below one that ends in its own way', 'one\ntwo\nand\nthree\nfour\n', 'one\r\ntwo\nand\nthree\rfour\r\n'],
  ['a line typed at the end', 'one\ntwo\nthree\nfour\nfive\n', 'one\r\ntwo\nthree\rfour\r\nfive\r\n'],
  ['a line deleted', 'one\nthree\nfour\n', 'one\r\nthree\rfour\r\n'],
  ['lines pasted over others', 'one\n2\n3\nfour\n', 'one\r\n2\r\n3\rfour\r\n'],
])('lines that end in different ways keep that where nothing has changed: %s', (_, typed, text) => {
  const file = 'one\r\ntwo\nthree\rfour\r\n';
  expect(edit(file, typed)).toBe(text);
  expect(edit(file, typed, inBox(file))).toBe(file);
  // Changes in two places, with untouched lines between them.
  expect(edit(file, typed, `${typed}.`)).toBe(`${text}.`);
});

test('a line typed above the first one ends as that one does', () => {
  expect(edit('one\n10 %\r20 %', 'zero\none\n10 %\n20 %')).toBe('zero\none\n10 %\r20 %');
});

test('a line end that was the only one is known when a line is typed again', () => {
  expect(edit('one\r\ntwo', 'onetwo', 'one two', 'one\n two')).toBe('one\r\n two');
});

test('another text in place of all of it has no line ends of the file', () => {
  expect(edit('one\r\ntwo\r\n', '', 'one\nother\n', 'one\nother\nand\n')).toBe('one\nother\nand\n');
  expect(edit('one\r\ntwo\r\n', '', 'other', 'other\nand')).toBe('other\nand');
  // Pasted over it without cutting it first. Only what was pasted tells that from a change in the middle.
  const pasted = afterChange(opened('one\r\ntwo\r\nthree\r\n'), 'one\n2\nthree\n', 'one\n2\nthree\n');
  expect(pasted.text).toBe('one\n2\nthree\n');
  expect(afterChange(pasted, 'one\n2\nthree\n4').text).toBe('one\n2\nthree\n4');
  expect(afterChange(opened('one\r\ntwo\r\nthree\r\n'), 'one\n2\nthree\n', '2').text).toBe('one\r\n2\r\nthree\r\n');
});

test('a text that was cut, or pasted over, brings its line ends back', () => {
  for (const file of ['one\r\ntwo\r\n', 'one\r\ntwo\nthree\r']) {
    const before = afterChange(opened(file), `${inBox(file)}more`);
    const box = inBox(before.text);
    expect(afterChange(afterChange(before, ''), box).text).toBe(before.text);
    const other = afterChange(before, 'a\nb\n', 'a\nb\n');
    expect(afterChange(other, box).text).toBe(before.text);
    expect(afterChange(afterChange(afterChange(other, 'a\nb\nc'), 'a\nb\n'), box).text).toBe(before.text);
    // From there on it is the text of the file again.
    expect(afterChange(afterChange(other, box), `${box}\nand`).text).toBe(`${before.text}${file.at(-1) === '\n' ? '\r\n' : '\r'}and`);
  }
});

test('a text that is dragged over from another box brings its line ends along', () => {
  const file = 'one\r\ntwo\nthree\r';
  const moved = afterChange(opened(''), inBox(file), file);
  expect(moved.text).toBe(file);
  expect(afterChange(moved, 'one\ntwo\nthree\nfour\n').text).toBe(`${file}four\r`);
  // Undo, and Redo.
  expect(afterChange(afterChange(moved, ''), inBox(file)).text).toBe(file);
  // Inside of another text it goes by that one.
  expect(afterChange(opened('zero\nfour\n'), 'zero\none\ntwo\nfour\n', 'one\r\ntwo\r\n').text).toBe('zero\none\ntwo\nfour\n');
});

/** A box with this text, and what it has told of the changes in it. */
function boxWith(text: string) {
  const told: string[][] = [];
  const target = {};
  let box!: ReturnType<typeof useLineEnds>;
  renderToStaticMarkup(createElement(() => {
    box = useLineEnds(text, (...change) => told.push(change));
    return null;
  }));
  return {
    told,
    /** Begins to drag a part of the text. What this returns ends it. */
    drag(selectionStart: number, selectionEnd: number) {
      const currentTarget = Object.assign(target, { selectionStart, selectionEnd });
      box.onDragStart({ currentTarget } as unknown as DragEvent<HTMLTextAreaElement>);
      return box.onDragEnd;
    },
    change(value: string, inputType: string) {
      box.onChange({ target: Object.assign(target, { value }), nativeEvent: { inputType } } as unknown as ChangeEvent<HTMLTextAreaElement>);
    },
  };
}

test('a text that is dragged elsewhere in its box leaves the line ends of the others, also if both changes are told as one', () => {
  // Safari tells of it only when the text is back in, and calls it by the first half.
  const box = boxWith('one\r\ntwo\nthree\rfour\r\n');
  const letGo = box.drag(4, 8);
  box.change('two\none\nthree\nfour\n', 'deleteByDrag');
  letGo();
  expect(box.told).toEqual([['two\r\none\r\nthree\rfour\r\n', 'typed']]);
});

test('what was dragged out of a box of the page counts as typed, and what comes from elsewhere as pasted', () => {
  const [from, to] = [boxWith('one\r\ntwo'), boxWith('')];
  const letGo = from.drag(0, 4);
  to.change('one\n', 'insertFromDrop');
  letGo();
  to.change('one\n', 'insertFromDrop');
  expect(to.told).toEqual([['one\r\n', 'typed'], ['one\n', 'pasted']]);
});

test('what is handed over is what the box holds, whatever was typed', () => {
  // The same changes on every run.
  let seed = 1;
  const next = (below: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % below;
  };
  const some = (parts: string[], most: number) => Array.from({ length: next(most) }, () => parts[next(parts.length)]).join('');
  for (let round = 0; round < 20_000; round++) {
    // With an old \r right before a \n, once what stood between them is deleted.
    const file = some(['a', 'b', '\r\n', '\n', '\r'], 10);
    let text = opened(file);
    for (let step = 0; step < 4; step++) {
      const box = inBox(text.text);
      const from = next(box.length + 1);
      const typed = box.slice(0, from) + some(['a', 'b', '\n'], 4) + box.slice(from + next(box.length - from + 1));
      if (typed === box) continue;
      text = afterChange(text, typed);
      expect(inBox(text.text), JSON.stringify({ file, box, typed })).toBe(typed);
    }
  }
});
