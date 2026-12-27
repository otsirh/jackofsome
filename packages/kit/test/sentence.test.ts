import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { Sentence, setApart } from '../src/Sentence.tsx';

const shown = (children: string) => renderToStaticMarkup(createElement(Sentence, { children }));

test('no part of a sentence stands beside another without an element of its own, and the names in it are not to be translated', () => {
  expect(shown('The file is ready.')).toBe('<span>The file is ready.</span>');
  expect(shown(`${setApart('договор.pdf')} and ${setApart('عقد.pdf')} are ready.`))
    .toBe('<bdi translate="no">договор.pdf</bdi><span> and </span><bdi translate="no">عقد.pdf</bdi><span> are ready.</span>');
});

test('a name with signs like those that set it apart does not end early', () => {
  expect(shown(`Not opened: ${setApart('\u2067one\u2069\ntwo\u2068')}`)).toBe('<span>Not opened: </span><bdi translate="no">one\ntwo</bdi>');
});
