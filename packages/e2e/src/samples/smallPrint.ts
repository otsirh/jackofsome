import type { Look } from '../looks.ts';

/** The digits from 0 to 9, each in five rows of three dots. */
const DIGITS = [
  '### #.# #.# #.# ###', '.#. ##. .#. .#. ###', '### ..# ### #.. ###', '### ..# ### ..# ###', '#.# #.# ### ..# ..#',
  '### #.. ### ..# ###', '### #.. ### #.# ###', '### ..# ..# ..# ..#', '### #.# ### #.# ###', '### #.# ### ..# ###',
].map((rows) => rows.replaceAll(' ', ''));

export interface SmallPrint {
  /** What the lines say, from the top: 0001, 0002 and so on. */
  lines: string[];
  /** Whether there is ink on this pixel, for whoever paints the picture. */
  isInk: (x: number, y: number) => boolean;
  /** What the lines say on the same picture as it came out, in whatever size. A question mark stands for a digit that nobody can tell. */
  readOn: (look: Look) => string[];
}

/**
 * For a picture of this size that has to stay readable: every `apart` pixels there is a line with nothing but its number, in
 * four digits that are made of dots of `dot` pixels. So it also shows whether everything is where it was.
 */
export function smallPrint({ width, height, left, apart, dot }: { width: number; height: number; left: number; apart: number; dot: number }): SmallPrint {
  const lines = Array.from({ length: Math.ceil(height / apart) - 1 }, (_, index) => String(index + 1).padStart(4, '0'));
  return {
    lines,
    isInk: (x, y) => {
      const line = Math.round(y / apart);
      // Two of the five rows are above the place of the line, and three below it.
      const row = Math.floor((y - line * apart) / dot) + 2;
      const column = Math.floor((x - left) / dot);
      // Between two digits one dot is free.
      if (row < 0 || row > 4 || column < 0 || column % 4 === 3) return false;
      return DIGITS[Number(lines[line - 1]?.[Math.floor(column / 4)])]?.[row * 3 + (column % 4)] === '#';
    },
    readOn: (look) => {
      const isDark = (x: number, y: number) => parseInt(look.at((x * look.width) / width, (y * look.height) / height).slice(1, 3), 16) < 128;
      return lines.map((_, index) => [0, 1, 2, 3].map((digit) => {
        const dots = Array.from({ length: 15 }, (_, at) => isDark(left + (digit * 4 + (at % 3) + 0.5) * dot, (index + 1) * apart + (Math.floor(at / 3) - 1.5) * dot));
        const read = DIGITS.indexOf(dots.map((dark) => (dark ? '#' : '.')).join(''));
        return read < 0 ? '?' : read;
      }).join(''));
    },
  };
}
