/*
 * On a page the browser breaks the lines of a text by itself, but not on a canvas, and not in a PDF. There it is done
 * here, by the rules that browsers follow, so that a person gets the lines they have seen.
 */

/** A line can end after these, whatever comes next. */
const SPACE = ' \\t\\u200b';
/** It can also end after a thin space, or the wide one of Chinese and Japanese, but not if a sign follows that no line starts with. */
const OTHER_SPACE = '\\u2000-\\u2006\\u2008-\\u200a\\u205f\\u3000';
/** Of the emoji that are older than all others, the ones that browsers take for signs of Chinese. */
const OLD_EMOJI = '⌚⌛⏰-⏳☀-☃☔☕☘☚-☟☹-☻♨♿⚽-⛈⛍⛏-⛑⛓⛔⛘⛙⛜⛟-⛡⛪⛱-⛵⛷-⛺⛽-✄✈-✍❤';
/** Chinese, Japanese, Korean and emoji: a line can end between any two of these. */
const WIDE = OLD_EMOJI + '\\u1100-\\u11ff\\u2e80-\\ua4cf\\ua960-\\ua97f\\uac00-\\ud7ff\\uf900-\\ufaff\\ufe30-\\ufe4f\\uff00-\\uffef\\u{1f000}-\\u{1f1e5}\\u{1f200}-\\u{3ffff}';
/** Dashes, a line can end after them. The last one is the hyphen of Hebrew. */
const DASH = '‐‒–\\u05be';
/** What no line starts with: accents, the end of a bracket or of a sentence, and what follows the first letter of a Korean syllable. */
const NOT_FIRST = DASH + '\\u1160-\\u11ff\\p{M}\\p{Emoji_Modifier}\\p{Pe}\\p{Pf}\\u200d\\u2060!"\',\\-./:;?|…،؛؟۔।॥、。々〜゛゜ゝゞ・ヽヾ！，．：；？｡､･ﾞﾟ';
/** Nor with these, except after such a space: units, and what holds together. */
const UNIT = '\\u00a0\\u202f‑%°‰′″％￠';
/** The small letters of Japanese, and what makes a letter long. Not every browser keeps them from the start of a line. */
const SMALL_KANA = 'ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶーㇰ-ㇿｧ-ｰ';
/** What no line ends with: the start of a bracket, and what belongs to the number after it. */
const NOT_LAST = '´\\p{Ps}\\p{Pi}\\u00a0\\u200d\\u202f\\u2060"\'$+\\\\¡¿£¥±‑€№￡￥';

/**
 * Where a line can end, and the spaces that hang over its end, where they take no room. Not all browsers do the same.
 * For ASCII, Chromium and Safari have a table of their own, by which a link or "and/or" stays whole. Firefox treats all
 * letters alike, as Unicode says: it ends a line after a slash, but not in a number with hyphens, and quotation marks
 * stay with what is on both sides of them.
 */
function rulesOf(isBroken: (text: string, width?: number) => boolean): { places: RegExp; hanging: RegExp } {
  const hasTable = !isBroken('a/a');
  // Safari looks into its table only after Latin letters, so there "София/Sofia" can be broken.
  const isTableForLatin = hasTable && isBroken('ж/a');
  // Chromium keeps quotation marks with what is next to them, except where all of that is Chinese. In Safari they are like brackets.
  const quotes = !hasTable || isBroken('一“a') ? '' : `(?:(?!\\p{Pi})|(?<=[${WIDE}])(?=\\p{Pi}[${WIDE}]))(?<!(?<![${WIDE}])\\p{Pf})`;
  const startsWithSmallKana = isBroken('ナー');
  // Thin spaces do take room, and in Safari also the wide one of Chinese and Japanese.
  const hanging = isBroken('一二\u3000', 2) ? /(?<![ \t\u200b])[ \t\u200b]+$/ : /(?<![ \t\u200b\u3000])[ \t\u200b\u3000]+$/;

  const spaces = SPACE + OTHER_SPACE;
  const notAfterSpace = NOT_FIRST + (startsWithSmallKana ? '' : SMALL_KANA) + spaces;
  const notFirst = notAfterSpace + UNIT + (hasTable ? '' : '\\p{Pi}');
  const notLast = NOT_LAST + (hasTable ? '' : '\\p{Pf}') + spaces;
  const between = [
    `(?<=[${WIDE}]\\p{M}*)|(?=[${WIDE}´])`,
    // Next to a flag, which is two letters.
    '(?<=(?<!\\p{RI})(?:\\p{RI}{2})+)|(?<!\\p{RI})(?=\\p{RI})',
    '(?<=[?…؛؟۔।॥])|(?<=—)(?!—)|(?<!—)(?=—)',
    '(?<=[,.:;])(?=[№€£¥±])',
    // Before a bracket. After a hyphen, but not after a minus. After a slash.
    ...(hasTable
      ? [
          '(?<=[!"#%&)*,.:;=>?\\]|}~])(?=[\\p{Ps}<])',
          `(?<=-)(?!\\d)|(?<=[a-z\\d]-)|(?<=[^${spaces}][${DASH}]|[${DASH}](?!\\p{L}))`,
          '(?<=[!/|}])(?![\\0-\\x7f«‹\\p{sc=Hebr}])',
        ]
      : [
          '(?<=[!),.:;?\\]}])(?=\\p{Ps})',
          `(?<=(?<!\\p{sc=Hebr})-)(?!\\d)|(?<=(?<!\\p{sc=Hebr})[${DASH}])`,
          '(?<=[!|])|(?<=[}])(?=[\\p{L}\\d])|(?<=/)(?![\\p{Nd}\\p{sc=Hebr}])',
        ]),
    ...(isTableForLatin ? ['(?<=[^\\0-\\xff][!/|])(?=[a-z])'] : []),
  ];
  const places = [
    `(?<=[${SPACE}])(?![${SPACE}])|(?<=[${OTHER_SPACE}])(?![${notAfterSpace}\\p{Pi}])`,
    // No line starts with a hyphen or ends with a plus sign, but one can end between two of them.
    hasTable ? '(?<=-)(?=-)' : '(?<=\\+)(?=\\+)',
    `(?<![${notLast}])(?![${notFirst}])${quotes}(?:${between.join('|')})`,
  ];
  return { places: new RegExp(places.join('|'), 'iu'), hanging };
}

/** The rules of this browser, and the language of the page that they are for: some browsers go by it. */
let known: { lang: string | undefined; places: RegExp; hanging: RegExp } | undefined;

function rulesHere() {
  // A worker has no page to ask.
  const page = globalThis.document?.body ? document.documentElement : undefined;
  if (!known || known.lang !== page?.lang) known = { lang: page?.lang, ...rulesOf(page ? isBroken : () => false) };
  return known;
}

/** Whether a text goes on in a second line, in a box as wide as so many Chinese characters. The browser itself tells. */
const isBroken = (text: string, width = 0): boolean => heightOf(text, width) > 1.5 * heightOf('a', 1);

function heightOf(text: string, width: number): number {
  const box = document.createElement('div');
  // Smaller letters could come out wider than the box, where somebody has told the browser how small letters may be.
  box.style.cssText = `all: initial; position: absolute; width: ${width}em; white-space: pre-wrap; font: 100px/1 serif`;
  box.textContent = text;
  document.body.append(box);
  const { height } = box.getBoundingClientRect();
  box.remove();
  return height;
}

/** Thai, Lao, Khmer and Burmese. They have no spaces between words, and only a dictionary can tell where one ends. */
const UNSPACED = '[\\p{sc=Thai}\\p{sc=Lao}\\p{sc=Khmr}\\p{sc=Mymr}]';
const HAS_UNSPACED = new RegExp(UNSPACED, 'u');
const BETWEEN_UNSPACED = new RegExp(`${UNSPACED}\\n${UNSPACED}`, 'u');

/**
 * Breaks a text into lines of this width, one after the other as they are asked for. `measure` tells how wide a line
 * is, in the same unit. A line break in the text stays one, and a word that is longer than a line is broken between
 * two of its letters. The spaces where a line was broken here are left out.
 */
export function* breakLines(text: string, width: number, measure: (line: string) => number): Generator<string, void> {
  const { places, hanging } = rulesHere();
  const fits = (line: string) => measure(line.replace(hanging, '')) <= width;
  /** How many pieces went on the last line. On most lines it is about as many, so the search starts there. */
  let count = 1;
  for (const paragraph of text.split('\n')) {
    let pieces = piecesOf(paragraph, places);
    for (let from = 0; from < pieces.length; from += count) {
      const line = (count: number) => pieces.slice(from, from + count).join('');
      count = Math.min(count, pieces.length - from);
      while (count > 0 && !fits(line(count))) count--;
      if (count === 0) {
        // Not even the first word has room, so in its place come its letters. What is left of it shares a line with the words after it.
        pieces = [...lettersOf(pieces[from]!), ...pieces.slice(from + 1)];
        from = 0;
        count = 1;
      }
      while (from + count < pieces.length && fits(line(count + 1))) count++;
      yield from + count < pieces.length ? line(count).replace(hanging, '') : line(count);
    }
  }
}

export interface Lines {
  /** Those of each paragraph. What has no room is missing. */
  paragraphs: string[][];
  isWhole: boolean;
  /** The widest of what has room on a line, and the narrowest of what has none. At any width between the two the lines are the same. */
  widest: number;
  next: number;
}

/** Breaks a text into lines of this width, and into no more than so many. */
export function linesIn(text: string, width: number, rows: number, measure: (line: string) => number): Lines {
  const result: Lines = { paragraphs: [], isWhole: true, widest: 0, next: Infinity };
  const measured = (line: string) => {
    const needed = measure(line);
    if (needed <= width) result.widest = Math.max(result.widest, needed);
    else result.next = Math.min(result.next, needed);
    return needed;
  };
  for (const paragraph of text.split('\n')) {
    const lines: string[] = [];
    result.paragraphs.push(lines);
    for (const line of breakLines(paragraph, width, measured)) {
      if (rows-- === 0) return { ...result, isWhole: false };
      lines.push(line);
    }
  }
  return result;
}

/** What a line can be made of: words, each with the spaces after it, and single characters in Chinese. */
function piecesOf(paragraph: string, places: RegExp): string[] {
  const pieces = paragraph.split(places);
  if (!HAS_UNSPACED.test(paragraph)) return pieces;
  return pieces.flatMap((piece) => {
    const words: string[] = [];
    for (const word of segmentsOf(piece, 'word')) {
      // A bracket or a number stays with the word that it is next to.
      if (words.length > 0 && !BETWEEN_UNSPACED.test(`${words.at(-1)}\n${word}`)) words.push(words.pop()! + word);
      else words.push(word);
    }
    return words;
  });
}

const lettersOf = (word: string) => segmentsOf(word, 'grapheme');

/** Firefox before version 125 has no Segmenter. There it is letters also where words are asked for. */
function segmentsOf(text: string, granularity: 'grapheme' | 'word'): string[] {
  if (!Intl.Segmenter) return text.match(/\p{RI}{2}|.[\p{M}\p{Emoji_Modifier}]*(?:\u200d.[\p{M}\p{Emoji_Modifier}]*)*/gsu) ?? [];
  return Array.from(new Intl.Segmenter(undefined, { granularity }).segment(text), ({ segment }) => segment);
}
