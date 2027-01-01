import { Children, createElement, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { inOrder, withCodes } from '../src/inOrder.tsx';

const shown = (text: string, put = inOrder as (text: string) => ReactNode) =>
  renderToStaticMarkup(createElement('pre', null, put(text))).slice('<pre>'.length, -'</pre>'.length).replaceAll('&quot;', '"');

test('every text with letters that are read from the right has an element of its own', () => {
  expect(shown('{"مبلغ": -12.5, "a": ["שם", 1]}')).toBe('{<bdi>"مبلغ"</bdi>: -12.5, "a": [<bdi>"שם"</bdi>, 1]}');
  // The number in a text belongs to it, and so do signs of JSON.
  expect(shown('{"a": "غرفة 5, {x}: 2", "b": 3}')).toBe('{"a": <bdi>"غرفة 5, {x}: 2"</bdi>, "b": 3}');
  // Digits of Arabic, and a mark that would turn all around that comes after it.
  expect(shown('["-١٢", "\u202eabc", 1]')).toBe('[<bdi>"-١٢"</bdi>, <bdi>"\u202eabc"</bdi>, 1]');
});

test('an escape in such a text is read from the left, and a quotation mark in it is not its end', () => {
  expect(shown(String.raw`["سطر\r\nسطر", "قال \"نعم\"", 1]`))
    .toBe(String.raw`[<bdi>"سطر<bdi dir="ltr">\r\n</bdi>سطر"</bdi>, <bdi>"قال <bdi dir="ltr">\"</bdi>نعم<bdi dir="ltr">\"</bdi>"</bdi>, 1]`);
});

test('so has every name in a path, and every word without quotes in a broken text', () => {
  expect(shown('مبلغ[0].العنوان_2["الاسم الكامل"].x')).toBe('<bdi>مبلغ</bdi>[0].<bdi>العنوان_2</bdi>[<bdi>"الاسم الكامل"</bdi>].x');
  expect(shown('{الاسم الكامل: -5}')).toBe('{<bdi>الاسم الكامل</bdi>: -5}');
  // The beginning of a long text can end within quotes.
  expect(shown('["one", "نص طويل. وهذا')).toBe('["one", <bdi>"نص طويل. وهذا</bdi>');
});

test('a text without such letters gets no elements', () => {
  for (const text of ['{"цена": -12.5, "名前": "山田"}', String.raw`{"a": "\u0645\n"}`, 'list[0]["first name"]', '']) expect(shown(text)).toBe(text);
});

test('nothing gets lost or added, also in a very long text', () => {
  const text = `[${String.raw`{"مبلغ": -12.5, "нота": "سطر\nسطر", "x": "\\"},`.repeat(10_000)}1]`;
  expect(shown(text).replaceAll(/<[^>]*>/g, '')).toBe(text);
  const escapes = `["س${String.raw`\n`.repeat(200_000)}", 1]`;
  expect(shown(escapes).replaceAll(/<[^>]*>/g, '')).toBe(escapes);
});

// What nobody can see is given by its number here too.
test.each([
  ['a space without any width', 'BG\u200b123', String.raw`\u200b`],
  ['a soft hyphen', 'Donau\u00addampf', String.raw`\u00ad`],
  ['a mark that turns letters around', 'invoice\u202efdp.exe', String.raw`\u202e`],
  ['a byte order mark', '\ufeffid', String.raw`\ufeff`],
  ['a control character', 'a\u0000b', String.raw`\u0000`],
  ['one that has a letter in JSON', 'a\bb', String.raw`\b`],
  ['the end of a line of an old Mac', 'one\rtwo', String.raw`\r`],
  ['half of an emoji', 'a\ud83d', String.raw`\ud83d`],
  ['several in a row', 'a\u200b\u200c\u2060b', String.raw`\u200b\u200c\u2060`],
  ['more in a row than anybody reads', `a${'\u200b'.repeat(5000)}b`, `${String.raw`\u200b`.repeat(10)}…`],
])('beside %s in a value stands its code, and the text stays as it is', (_, value, code) => {
  const html = shown(`"${value}"`, withCodes);
  expect([...html.matchAll(/data-code="([^"]*)"/g)].map((match) => match[1])).toEqual([code]);
  expect(html.replaceAll(/<[^>]*>/g, '')).toBe(`"${value}"`);
});

test.each([
  'first\u00a0name', 'one\ntwo', 'one\r\ntwo\r\n', 'a\tb ', String.raw`a literal \u200b`,
  'می\u200cخواهم', 'क्\u200dष', '👨\u200d👩\u200d👧', '❤\ufe0f\u200d🔥', '1\ufe0f\u20e3', '氏名\u3000漢字',
  '🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}', '葛\u{e0100}城',
])('nothing is added to a value in which everything can be seen: %s', (value) => expect(shown(`"${value}"`, withCodes)).toBe(`"${value}"`));

test('no element has thousands of others in it, which would hold React and Firefox for seconds', () => {
  /** How many texts and elements each element has in it. */
  const sizes = (node: ReactNode): number[] => Children.toArray(node).flatMap((child) => {
    if (!isValidElement<{ children: ReactNode }>(child)) return [];
    return [Children.count(child.props.children), ...sizes(child.props.children)];
  });
  for (const text of [
    // A list of people, and a web page in one text.
    `[${'{"مبلغ": -12.5, "اسم": "محمد"}, '.repeat(20_000)}1]`,
    `["${String.raw`[p class=\"نص\"]سطر[/p]\n`.repeat(20_000)}"]`,
  ]) {
    expect(Math.max(...sizes(createElement('pre', null, inOrder(text))))).toBeLessThan(100);
    expect(shown(text).replaceAll(/<[^>]*>/g, '')).toBe(text);
  }
  const soft = `"${'Donau\u00addampf\u00adschiff '.repeat(20_000)}"`;
  expect(Math.max(...sizes(createElement('span', null, withCodes(soft))))).toBeLessThan(100);
  expect(shown(soft, withCodes).replaceAll(/<[^>]*>/g, '')).toBe(soft);
  // So many in a row that a rule which took all of them at once would fail.
  const millions = '\u200b'.repeat(6_000_000);
  expect(shown(millions, withCodes).replaceAll(/<[^>]*>/g, '') === millions).toBe(true);
});
