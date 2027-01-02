import { expect } from 'vitest';
import { any, promise, several, type Next } from '../../../packages/kit/test/promise.ts';
import { ordinarySpaces, parseJson, printJson } from '../src/parse.ts';

const SPACES = ['', '', '', ' ', '\n', '\t', '\r\n', '\r', '  '];
const WORDS = ['null', 'true', 'false', '0', '-0', '1.0', '1e2', '1E+400', '-0.5e-10', '12345678901234567890', '1e-400'];
const LETTERS = [
  'a', 'ж', ' ', '/', '\\/', '\\"', '\\\\', '\\n', '\\u0416', '\\ud83d\\ude00', '\\ud83d', '\\u0000', '\ud83d', '😀', 'e\u0301', '\u200b', '\u00a0', '\u2028', '\u007f', '\ufeff',
  '__proto__', '//', ',', ':', '{', ']', "'",
];

/** The parts of a valid text. Between any two of them there may be spaces. */
function valid(next: Next, depth = 0): string[] {
  const text = () => `"${several(next, 4, () => any(next, LETTERS)).join('')}"`;
  const inside = (ends: string, one: () => string[]) => [ends[0]!, ...several(next, 4, (index) => [...(index > 0 ? [','] : []), ...one()]).flat(), ends[1]!];
  return [
    () => [any(next, WORDS)], () => [text()],
    () => inside('[]', () => valid(next, depth + 1)), () => inside('{}', () => [text(), ':', ...valid(next, depth + 1)]),
  ][next(depth < 4 ? 4 : 2)]!();
}

const MISTAKES = [
  '', ',', ':', '"', "'", '{', '}', '[', ']', '\\', '\\u12', '\\x', '0', '01', '.', 'e', '-', '+', '//', '/*', 'tru', 'None', 'NaN', '\0', '\n', '\u00a0', '\u200b', '\ufeff', '\u3000', '“', '，', 'а',
];
/** The text with up to three mistakes in it, half of the time without any. */
function spoiled(next: Next, text: string): string {
  for (let left = Math.max(0, next(6) - 2); left > 0; left--) {
    const at = next(text.length + 1);
    text = text.slice(0, at) + any(next, MISTAKES) + text.slice(at + next(3));
  }
  return text;
}

/** What the browser says of a text. */
function reproach(text: string): string {
  try {
    JSON.parse(text);
    return '';
  } catch (error) {
    return (error as Error).message;
  }
}
/** Whether the browser finds nothing wrong so far, only that the text is not finished, or not even that. */
function isBeginning(text: string): boolean {
  const said = reproach(text);
  return /^$|end of JSON input|^Unterminated/.test(said) || Number(/position (\d+)/.exec(said)?.[1]) === text.length;
}

promise('a text is read as the browser reads it, and comes out as it was written', {
  rounds: 4000,
  make: (next) => spoiled(next, valid(next).flatMap((part) => [any(next, SPACES), part]).join('') + any(next, SPACES)),
  keep: (text) => {
    // Whoever reads JSON may pass over a byte order mark at the start. We do, and the browser does not.
    const unmarked = text.replace(/^\ufeff/, '');
    const read = parseJson(text);
    expect(read.ok).toBe(reproach(unmarked) === '');
    if (!read.ok) {
      const { offset, line, column } = read.problem;
      expect(offset >= 0 && offset <= text.length && line > 0 && column > 0).toBe(true);
      // It is the first mistake that is shown.
      expect(isBeginning(text.slice(0, offset).replace(/^\ufeff/, ''))).toBe(true);
      return;
    }
    // Nothing but the spaces between the parts is gone.
    const short = printJson(read.node, '');
    expect(short).toBe(unmarked.replace(/("(?:[^"\\]|\\.)*")|[ \t\r\n]+/g, '$1'));
    expect(JSON.parse(short)).toEqual(JSON.parse(unmarked));
    const formatted = printJson(read.node, '  ');
    const again = parseJson(formatted);
    expect(again.ok && [printJson(again.node, '  '), printJson(again.node, '')]).toEqual([formatted, short]);
  },
});

promise('whatever stands for a space between the parts becomes one, and nothing inside quotes changes', {
  rounds: 2000,
  make: (next) => valid(next).flatMap((part) => [any(next, [...SPACES, '\u00a0', '\u200b', '\ufeff', '\u3000', '\u2028', ' \u202f', '\u00ad\u2003']), part]),
  keep: (parts) => {
    const text = parts.join('');
    const change = ordinarySpaces(text);
    const after = change ? text.slice(0, change.start) + change.text + text.slice(change.end) : text;
    const read = parseJson(after);
    expect(read.ok && printJson(read.node, '')).toBe(parts.filter((_, index) => index % 2 === 1).join(''));
  },
});
