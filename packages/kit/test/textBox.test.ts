import { expect, test, vi } from 'vitest';
import {
  broughtBack, changed, cleared, emptyBox, hasUnsavedText, isLarge, opened, pasted, rewritten, savedElsewhere, showing, type TextBox,
} from '../src/textBox.ts';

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

const LINE = 'a line of some length, as there are many\n';
const lines = LINE.repeat(100_000);
const oneLine = '[1,2,3],'.repeat(200_000);

test('a text is large by its size, or by its longest line', () => {
  expect([LINE.repeat(50_000), lines, oneLine, 'x'.repeat(900_000), '', `${'x'.repeat(900_000)}\r`.repeat(3)].map(isLarge)).toEqual([false, true, true, false, false, false]);
  expect(isLarge(`${LINE.repeat(1000)}${'x'.repeat(1_100_000)}`)).toBe(true);
  // On a phone much less is large.
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  expect([LINE.repeat(20_000), LINE.repeat(50_000), 'x'.repeat(300_000), 'x'.repeat(600_000)].map(isLarge)).toEqual([false, true, false, true]);
  vi.unstubAllGlobals();
});

test('of a large text the box has the beginning, or whole lines around a place in it', () => {
  const now = box(open(lines));
  const shown = ({ text, part }: TextBox) => text.slice(part!.start, part!.end);
  expect(now.part!.start).toBe(0);
  for (const place of [0, 41, 2_000_000, lines.length - 1]) {
    const { start, end } = showing(now, place).part!;
    expect(start <= place && place < end && end - start <= 100_000, String(place)).toBe(true);
    expect(shown(showing(now, place))).toMatch(/^(?:a line of some length, as there are many\n)+$/);
  }
  // Half of an emoji is no character.
  const faces = box(open('😀'.repeat(1_000_000)));
  for (const place of [0, 700_000, 700_001, 1_999_999]) expect(shown(showing(faces, place))).toMatch(/^(?:😀)+$/u);
  // Any other is in the box as a whole.
  const small = box(open('[1]'));
  expect(small.part).toBeUndefined();
  expect(showing(small, 2)).toBe(small);
});

test('a large text that is pasted comes as from a file, and what somebody typed is not lost', () => {
  const pasteLarge = (text: string, isAll = true) => (box: TextBox) => pasted(box, text, isAll);
  const over = box(type('typed'), pasteLarge(lines));
  expect(over).toMatchObject({ text: lines, before: { text: 'typed' }, part: { start: 0 } });
  // Only the button still has what was typed.
  expect(hasUnsavedText(over)).toBe(true);
  expect(broughtBack(over)).toMatchObject({ text: 'typed', part: undefined });
  expect(hasUnsavedText(box(pasteLarge(lines)))).toBe(false);
  expect(hasUnsavedText(box(open('file'), pasteLarge(lines)))).toBe(false);
  // What was typed is a part of it now, and there it is nowhere else.
  const around = box(type('typed'), pasteLarge(`typed${lines}`, false));
  expect([hasUnsavedText(around), broughtBack(around).text]).toEqual([true, 'typed']);
  // The one that gives way can be the large one.
  expect(box(open(oneLine), (box) => rewritten(box, `${oneLine}1`), cleared, broughtBack)).toMatchObject({ text: `${oneLine}1`, part: { start: 0 } });
  expect(box(open(oneLine), cleared).part).toBeUndefined();
  expect(box(open(lines), open('small')).part).toBeUndefined();
});

test('a large text that was changed as a whole is nowhere else', () => {
  const now = box(open(oneLine), (box) => showing(box, 500_000), (box) => rewritten(box, `${oneLine}1`));
  expect(now.part).toEqual({ start: 450_000, end: 550_000 });
  expect(hasUnsavedText(now)).toBe(true);
  expect(now.edited).toBe(true);
});
