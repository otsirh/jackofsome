import type { CSSProperties } from 'react';
import { broughtDown, type ExactLetters } from './exactLetters.ts';
import type { TextBlock } from './textBlock.ts';

let padding: number | undefined;

/** How many pixels the browser leaves empty on each side of a text in several lines, whatever its style says. On older iPhones there are three. */
export function ownPadding(): number {
  if (padding === undefined) {
    const box = document.createElement('textarea');
    // Two letters have room on one line, however large the browser draws them, unless some of it is taken.
    box.style.cssText = 'all: initial; position: absolute; box-sizing: border-box; width: calc(3ch + 3px); height: 0; overflow: hidden; font: 10px/10px monospace';
    document.body.append(box);
    const [one, two] = ['a', 'a a'].map((text) => {
      box.value = text;
      return box.scrollHeight;
    }) as [number, number];
    padding = two > one ? 3 : 0;
    box.remove();
  }
  return padding;
}

/**
 * How a `<textarea>` has to look for the browser to break a text into the same lines as `fitBlock` has, and to cut
 * nothing off. It goes into an element with the style `around`, which lies over the lines. `scale` is how many pixels
 * there are for each unit of the block, and `exact` comes from `useExactLetters()`.
 */
export function typingBox(
  { width, height, size, next, isWhole }: TextBlock, scale: number, fromRight: boolean, exact: (size: number) => ExactLetters,
): { around: CSSProperties; input: CSSProperties } {
  const letters = size * scale;
  const { fontSize, larger } = exact(letters);
  // Room for a letter and the caret while there is nothing in it yet.
  const least = 1.6 * letters;
  // Browsers round the widths of letters, each in its own way, so the lines need a little more room than they take. With
  // much more, a word could come up from the next line.
  const room = Math.max(least, Math.min(width * scale + 0.3 * letters, ((width + next) / 2) * scale));
  // Some scripts have signs far above and below their letters. At the sides a letter reaches out of its line only a little,
  // and with more room there, a page could be scrolled sideways while somebody writes at its edge.
  const above = letters;
  const aside = Math.max(0.4 * letters, ownPadding());
  return {
    around: { width: Math.max(least, width * scale), height: height * scale },
    input: {
      position: 'absolute', margin: 0, top: -above, [fromRight ? 'right' : 'left']: -aside,
      width: (room + 2 * aside) * larger, height: (height * scale + 2 * above) * larger,
      padding: `${above * larger}px ${aside * larger - ownPadding()}px`,
      fontSize, ...broughtDown(larger, fromRight ? '100% 0' : '0 0'),
      overflow: isWhole ? 'hidden' : 'auto',
    },
  };
}
