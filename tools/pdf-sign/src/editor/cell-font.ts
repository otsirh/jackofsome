import { orHalf } from '@jackofsome/kit';
import { fontFile, letters, u16, type FontParts } from '../engine/font-file.ts';
import { ATTACHED, IN_TWO, JOINED, JOINING, ONE_IN_TAMIL } from '../engine/letters.ts';

/*
 * A font with nothing to see in it, in which every letter is as wide as a cell. A browser lays out by itself what is in a box
 * to write in, and no style gives each letter a cell: in most scripts some are wider than others, and some are joined. In this
 * font the cursor and what is selected are where the letter has its cell. What is a letter here is one in `letters.ts` too.
 * The letters themselves are drawn over the box.
 */

/** What the characters are. Each kind has a glyph of its own, and those of most kinds are as wide as a cell. */
const KINDS: { characters: string; isWide: boolean }[] = [];
const kindOf = (characters: string, isWide: boolean): number => KINDS.push({ characters, isWide }) + OTHERS;
/** The first two glyphs: for what is missing, and for all that is of no kind, which is a letter. */
const OTHERS = 1;

/** What takes the place of several glyphs in a row. Those with the most are first. */
const RULES: [glyphs: number[], becomes: number][] = [];

// A character is of the first kind that fits.
const NOTHING = kindOf('\\u200c', false);
const ZWJ = kindOf('\\u200d', false);
const inTamil = new Map([...new Set(ONE_IN_TAMIL.join(''))].map((char) => [char, kindOf(char, /\p{L}/u.test(char))]));
for (const letter of ONE_IN_TAMIL) RULES.push([[...letter].map((char) => inTamil.get(char)!), OTHERS]);
const joined = kindOf(JOINED, true);
for (const [signs, between] of JOINING) {
  const sign = kindOf(signs, false);
  // Most browsers pass over a joiner that no rule asks for, and would join what it keeps apart.
  RULES.push(between ? [[sign, ZWJ, joined], NOTHING] : [[sign, ZWJ], NOTHING]);
  if (between !== '\u200d') RULES.push([[sign, joined], NOTHING]);
}
const flag = kindOf('\\p{RI}', true);
RULES.push([[flag, flag], OTHERS]);
for (const [sign, between, letter] of IN_TWO) {
  const [before, mark, after] = [kindOf(sign, false), kindOf(between, false), kindOf(letter, true)];
  RULES.push([[before, mark, after], NOTHING], [[before, after], NOTHING]);
}
kindOf(ATTACHED, false);
/**
 * After a joiner it is a part of the picture before. This is no rule like the others: one that begins with a joiner has browsers
 * look at each of them for the picture behind all the others, and a file can have thousands in a row.
 */
const PICTURE = kindOf('\\p{Extended_Pictographic}', true);

/**
 * The characters that it has no glyph for. With a circle there, browsers would put one under a sign without a letter. And where
 * a font knows nothing of Thai, they look among the private ones for signs in other places.
 */
const LEFT_OUT = new RegExp(orHalf(String.raw`\u25cc\p{Co}`), 'u');

let runs: FontParts['runs'] | undefined;

/** All characters, as runs of one kind. They are the same in every such font. */
function runsOfKinds(): FontParts['runs'] {
  const found: FontParts['runs'] = [];
  const kinds = KINDS.map(({ characters }) => new RegExp(`[${characters}]`, 'u'));
  const isOfAny = new RegExp(`[${KINDS.map(({ characters }) => characters).join('')}]`, 'u');
  for (let code = 0x20; code < 0x20000; code++) {
    const char = String.fromCodePoint(code);
    if (LEFT_OUT.test(char)) continue;
    const glyph = isOfAny.test(char) ? kinds.findIndex((kind) => kind.test(char)) + OTHERS + 1 : OTHERS;
    const last = found.at(-1);
    if (last?.[2] === glyph && last[1] === code - 1) last[1] = code;
    else found.push([code, code, glyph]);
  }
  // The rest are Chinese letters, and what says which form of one is meant.
  return [...found, [0x20000, 0x3ffff, OTHERS], [0xe0100, 0xe01ef, NOTHING]];
}

/** A table that begins with a list of where each of its parts is. */
function inParts(head: number[], parts: number[][], tail: number[] = []): number[] {
  let at = head.length + 2 * parts.length;
  return [...head, ...u16(...parts.map((part) => (at += part.length) - part.length)), ...parts.flat(), ...tail];
}

/** The rules as a table of the font. What becomes one is called a ligature there. */
function substitutions(): number[] {
  const firsts = [...new Set(RULES.map(([[first]]) => first!))].sort((a, b) => a - b);
  const sets = firsts.map((first) => RULES.filter(([glyphs]) => glyphs[0] === first))
    .map((rules) => inParts(u16(rules.length), rules.map(([glyphs, becomes]) => u16(becomes, glyphs.length, ...glyphs.slice(1)))));
  const coverage = 6 + 2 * sets.length + sets.flat().length;
  const ligatures = inParts(u16(1, coverage, sets.length), sets, u16(1, firsts.length, ...firsts));
  // For any script. Without the second feature, which does nothing, browsers would join the letters of Arabic by themselves, and
  // make one of two.
  const scripts = [...u16(1), ...letters('DFLT'), ...u16(8, 4, 0, 0, 0xffff, 2, 0, 1)];
  const features = [...u16(2), ...letters('ccmp'), ...u16(14), ...letters('isol'), ...u16(22, 0, 2, 0, 1, 0, 0)];
  // The second one says where the third is to be used: on a picture with a joiner before it.
  const afterJoiner = u16(3, 1, 18, 1, 24, 0, 1, 0, 2, 1, 1, ZWJ, 1, 1, PICTURE);
  const lookups = inParts(u16(3), ([[4, ligatures], [6, afterJoiner], [1, u16(2, 8, 1, NOTHING, 1, 1, PICTURE)]] as const)
    .map(([type, table]) => [...u16(type, 0, 1, 8), ...table]));
  const from = 10 + scripts.length;
  return [...u16(1, 0, 10, from, from + features.length), ...scripts, ...features, ...lookups];
}

/** The font in which a letter is so many ems wide, as the bytes of a TrueType file. */
export function cellFont(name: string, width: number): Uint8Array<ArrayBuffer> {
  // No number in a font can be larger than 65535.
  const em = Math.max(16, Math.min(16384, Math.floor(60000 / width)));
  const cell = Math.min(0xffff, Math.round(width * em));
  // A font without any shape is none to some browsers. This one is of a character that is missing, and those get another font.
  const shape = [...u16(1, 0, 0, 1, 1, 2, 0), 1, 1, 1, ...u16(0, 1, 0, 0, 0, 1), 0];
  return fontFile({
    name,
    em,
    glyphs: [{ shape, width: cell }, { shape: [], width: cell }, ...KINDS.map(({ isWide }) => ({ shape: [], width: isWide ? cell : 0 }))],
    runs: (runs ??= runsOfKinds()),
    GSUB: substitutions(),
  });
}
