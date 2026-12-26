import { expect, test } from 'vitest';
import { broughtBack, changed, cleared, emptyBox, hasUnsavedText, opened, savedElsewhere, type TextBox } from '../src/textBox.ts';

const report = new File([], 'report.json');
const invoice = new File([], 'invoice.json');

/** The box after these steps, each of which gives it a text, or does something with the one that is there. */
const box = (...steps: ((box: TextBox) => TextBox)[]) => steps.reduce((before, step) => step(before), emptyBox);
const type = (text: string) => (box: TextBox) => changed(box, text, 'typed');
const paste = (text: string) => (box: TextBox) => changed(box, text, 'pasted');
const pasteOver = (text: string) => (box: TextBox) => changed(box, text, 'pastedOver');
const undo = (text: string) => (box: TextBox) => changed(box, text, 'undone');
const open = (text: string, from = report) => (box: TextBox) => opened(box, text, from);
const save = (box: TextBox) => savedElsewhere(box, box.text);

test('a text that was opened, pasted or copied since is somewhere else, and closing the tab asks nothing about it', () => {
  for (const [name, now] of Object.entries({
    'an empty box': box(),
    'a file': box(open('file')),
    'a paste': box(paste('one')),
    'one paste after another': box(paste('one'), paste('one two')),
    'a paste into a file': box(open('file'), paste('file and more')),
    'a paste over what was typed': box(type('typed'), pasteOver('one')),
    'a file over what was pasted': box(paste('one'), open('file')),
    'a copy, or a file made of it': box(type('typed'), save),
    'a letter typed into a file and undone': box(open('file'), type('file.'), undo('file')),
    'nothing but blanks': box(type(' \n')),
    'all of it deleted by hand': box(type('typed'), type('')),
    '"Clear"': box(type('typed'), cleared),
    'a file after "Clear"': box(type('typed'), cleared, open('file')),
    'a paste after "Clear"': box(type('typed'), cleared, paste('one')),
  })) expect(hasUnsavedText(now), name).toBe(false);
});

test('a text that was typed is nowhere else, and closing the tab asks', () => {
  for (const [name, now] of Object.entries({
    'a letter': box(type('t')),
    'a letter in a file': box(open('file'), type('file.')),
    'a part of a file deleted': box(open('file'), type('fil')),
    'a paste into what was typed': box(type('typed'), paste('typed and more')),
    'a letter after a paste': box(paste('one'), type('one.')),
    'a letter after a copy': box(type('typed'), save, type('typed.')),
    'a step back from what was copied': box(type('typed'), type('typed.'), save, undo('typed')),
    'a file in its place': box(type('typed'), open('file')),
    'what was typed is back again': box(type('typed'), open('file'), broughtBack),
    'what was cleared is back again': box(type('typed'), cleared, broughtBack),
  })) expect(hasUnsavedText(now), name).toBe(true);
});

test('what was copied is what was in the box when the button was pressed', () => {
  // The browser may ask first whether the page may do that. Meanwhile one can go on typing, or open a file.
  expect(hasUnsavedText(savedElsewhere(box(type('typed'), type('typed.')), 'typed'))).toBe(true);
  expect(hasUnsavedText(savedElsewhere(box(paste('one'), open('file')), 'one'))).toBe(false);
});

test('what was typed can be brought back after "Clear", and after a file took its place', () => {
  for (const step of [cleared, open('file')]) {
    const now = box(type('typed'), step);
    expect(now.before?.text).toBe('typed');
    expect(broughtBack(now)).toMatchObject({ text: 'typed', before: undefined });
  }
  // It gives way to nothing but another text that was typed. That one comes in its place, and neither is lost.
  expect(box(type('typed'), open('file'), open('another')).before?.text).toBe('typed');
  const both = box(type('typed'), open('file'), type('file.'));
  expect(broughtBack(both)).toMatchObject({ text: 'typed', before: { text: 'file.' } });
  expect(broughtBack(broughtBack(both))).toMatchObject({ text: 'file.', before: { text: 'typed' } });
});

test('what is somewhere else is not kept, nor what a new text was begun after', () => {
  for (const [name, now] of Object.entries({
    'a file': box(open('file'), cleared),
    'a paste': box(paste('one'), open('file')),
    'what was copied': box(type('typed'), save, cleared),
    'blanks': box(type(' '), cleared),
    'a new text': box(type('typed'), cleared, type('n')),
    'a new paste': box(type('typed'), cleared, paste('new')),
    'a new file': box(type('typed'), cleared, open('file')),
  })) expect(now.before, name).toBeUndefined();
});

test('a slip does not take away what could be brought back', () => {
  for (const [name, now] of Object.entries({
    'a blank in the empty box': box(type('typed'), cleared, type(' ')),
    '"Clear" pressed twice': box(type('typed'), cleared, type(' '), cleared),
    'the file in its place deleted, and undone': box(type('typed'), open('file'), type(''), undo('file')),
  })) expect(now.before?.text, name).toBe('typed');
});

test('the box knows the file its text was read from until another text is in it', () => {
  expect(box(open('file')).from).toBe(report);
  expect(box(open('file'), type('file.'), paste('file. More')).from).toBe(report);
  expect(box(open('file'), type(''), undo('file')).from).toBe(report);
  expect(box(open('file'), open('another', invoice)).from).toBe(invoice);
  expect(box(open('file'), type('file.'), open('another', invoice), broughtBack).from).toBe(report);
  expect(box(open('file'), type('file.'), cleared, broughtBack).from).toBe(report);

  expect(box(open('file'), pasteOver('one')).from).toBeUndefined();
  expect(box(open('file'), type(''), type('n')).from).toBeUndefined();
  expect(box(open('file'), cleared, type('n')).from).toBeUndefined();
  expect(box(type('typed'), open('file'), broughtBack).from).toBeUndefined();
});
