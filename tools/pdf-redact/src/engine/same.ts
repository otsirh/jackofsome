/**
 * What counts as the same text. The check of the finished file, the look at its name, the button that covers the other
 * places and the list of what was found all ask here, so none of them can miss what another one sees.
 *
 * A text is the same however it is spaced, with hyphens or without, and whichever case it is in. From four letters on, it is
 * looked for inside longer words too: "Петров" is in "Петрова". A shorter one is in others by chance, "Иво" in "живота" and
 * "482" in "14825", so it has to stand there as a word or a number of its own.
 */

const pairs = (text: string) => new Map(Array.from(text.matchAll(/(.)(.)/gu), ([, one, other]) => [one!, other!]));

/**
 * What is in a file in place of a letter, each before that letter. Where a font has one shape for two characters, Chromium
 * prints the one that Unicode has first: for "马" the sign "⻢", which dictionaries go by. Most of such signs are the same
 * letter by the rules of Unicode too, but not these.
 */
const SIGNS = pairs(
  '⺁厂⺂乛⺃乚⺄乙⺅亻⺉刂⺊卜⺎兀⺏尣⺐尢⺒巳⺓幺⺔彑⺕彐⺖忄⺘扌⺙攵⺛旡⺞歺⺟母⺠民⺡氵⺢氺⺣灬⺤爫⺦丬⺧牛⺨犭⺩王⺫目⺬示⺭礻⺯糹⺰纟⺱罓⺲罒⺴网⺶羊⺷羊⺸羋⺹耂⺺肀⺻聿⺼肉⺽臼' +
  '⺾艹⻁虎⻂衤⻃覀⻄西⻅见⻆角⻈讠⻉贝⻊足⻋车⻌辶⻍辶⻎辶⻏阝⻐钅⻑長⻒镸⻓长⻔门⻕阜⻖阝⻗雨⻘青⻙韦⻚页⻛风⻜飞⻝食⻟飠⻠饣⻡首⻢马⻣骨⻤鬼⻥鱼⻦鸟⻧卤⻨麦⻩黄⻪黾⻫斉⻬齐⻭歯⻮齿⻯竜⻰龙⻱龜⻲亀⻳龟' +
  '㬵胶㬺幐㮣槩ĸк' +
  // Where Adobe has put the letters that its fonts have in more than one shape: raised ones, small capitals, and those that Serbian writes in another way.
  '\uf6bej\uf6c4г\uf6c5б\uf6c6д\uf6c7п\uf6c8т\uf6dc1\uf6df¢\uf6e0¢\uf6e1,\uf6e2,\uf6e3$\uf6e4$\uf6e5-\uf6e6-\uf6e7.\uf6e8.' +
  '\uf6e9a\uf6eab\uf6ebd\uf6ece\uf6edi\uf6eel\uf6efm\uf6f0o\uf6f1r\uf6f2s\uf6f3t\uf6f9ł\uf6faœ\uf6fdš\uf6ffž',
).set('\uf001', 'fi').set('\uf002', 'fl').set('\uf6bf', 'LL').set('\uf6c0', 'll');
/** Where fonts for Windows and for the Mac have the marks of Thai for tall letters and over other marks: from these signs on, each by its end. */
const THAI = {
  0xf700: '10 34 35 36 37 48 49 4a 4b 4c 48 49 4a 4b 4c 0d 31 4d 47 48 49 4a 4b 4c 38 39 3a',
  0xf884: '31 34 35 36 37 47 48 48 48 49 49 49 4a 4a 4a 4b 4b 4b 4c 4c 4c 4d 0d 38 39 3a 10',
};
for (const [first, ends] of Object.entries(THAI)) {
  for (const [index, end] of ends.split(' ').entries()) SIGNS.set(String.fromCharCode(Number(first) + index), String.fromCharCode(0x0e00 + parseInt(end, 16)));
}
/** Figures that go below the line, and small capitals, at the end of their own letters: U+F738 is an "8" and U+F770 a "p". */
const LOWER_FIGURES = String.raw`\uf721\uf724\uf726\uf730-\uf739\uf73f\uf760-\uf77a\uf7a1\uf7a2\uf7a8\uf7af\uf7b4\uf7b8\uf7bf\uf7e0-\uf7f6\uf7f8-\uf7ff`;
const SIGN = new RegExp(`[\\u2f00-\\u2fd5${LOWER_FIGURES}${[...SIGNS.keys()].join('')}]`, 'g');
/** The letters that are meant, where the file has some other character for them. */
export const asLetters = (text: string) => text.replace(SIGN, (sign) =>
  SIGNS.get(sign) ?? (sign >= '\uf700' ? String.fromCharCode(sign.charCodeAt(0) - 0xf700) : sign.normalize('NFKC')));

/** Stands for a letter of which the file has the shape, but does not say which one it is. */
export const UNREAD = '\ufffd';
/** Stands where covered text was taken out, so that what was on either side of it does not read as one word. */
export const GAP = '\0';

/** What Arabic and Hebrew are written with or without, and characters that only tell how to lay a text out. */
const OPTIONAL = /[\p{Cf}\p{VS}\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u0610-\u061a\u0640\u064b-\u0652\u0654\u0655\u0670\u06d6-\u06ed]/gu;
/** What counts of a text, for telling how long it is. The line that Arabic draws its words out with is no letter. */
const counted = (text: string) => asLetters(text).normalize('NFKC').replace(OPTIONAL, '').match(/[\p{L}\p{N}\ufffd]/gu) ?? [];

/** How many letters and digits make a text long enough to be looked for inside other words. */
const LONG = 4;
export const lettersIn = (text: string) => counted(text).length;
export const isShort = (text: string) => lettersIn(text) < LONG;
/**
 * Whether it means something that a text was found, or was not. A single letter or digit is on every page, and of letters
 * that cannot be read none can be told from another.
 */
export const isSought = (text: string) => lettersIn(text) >= 2 && counted(text).some((letter) => letter !== UNREAD);

/** Marks that go missing with the case or the hand: those of Greek, the two dots of the Russian "ё", the one of the Turkish "İ". */
const LOOSE_MARKS = /[\u0370-\u03ff]\p{M}+|[\u0415\u0435]\u0308|[Ii]\u0307/gu;
/** Stands for such a mark, which does not count but is a part of its word. Nothing prints it, and it is a mark itself. */
const SILENT = '\u034f';
const SKIPPED = /[\s\u034f]+/g;
/**
 * What is passed over in all that somebody has written. At the end of a line nothing tells a hyphen that belongs to a word, as in
 * "Anna-Maria", from one that only divides it there. And a number is written with hyphens, with spaces or with nothing.
 */
const PASSED_OVER = /[\s\u034f-]+/g;

/** What makes no difference, and what it is compared as. A text has to come out as long whether it is taken whole or a letter at a time. */
const ALIKE: [RegExp, string][] = [
  [OPTIONAL, ''],
  [/[‘’ʼ′`]/g, "'"],
  // The last one is what programs that recognize the text of a scan take a hyphen at the end of a line for.
  [/[\p{Pd}−¬]/gu, '-'],
  [/ß/g, 'ss'],
  [/ẞ/g, 'SS'],
  // "ț" has a comma, and many fonts have a "ţ" for it.
  [/\u0327/g, '\u0326'],
  // The Thai "ำ" is a circle and an "า", and the mark of the tone may come before the circle or after it.
  [/\u0e4d([\u0e48-\u0e4b])/g, '$1\u0e4d'],
  // The Arabic word for God is one sign, "ﷲ", which in some fonts has its first letter in front of it.
  [/\u0627\u0627(?=\u0644\u0644\u0647)/g, `\u0627${SILENT}`],
];

/** Nothing in here has another form. Drawings are like that, and there may be a hundred megabytes of them in a file. */
const PLAIN = /^[\x00-\x5f\x61-\x7f]*$/;
/** Letters are taken apart and not put together: "й" is "и" and its mark. A small raised digit is no part of the number before it. */
function apart(text: string): string {
  if (PLAIN.test(text)) return text;
  const letters = asLetters(text).replace(/\p{No}/gu, '\v$&\v').replace(/´/g, "'").normalize('NFKD');
  return ALIKE.reduce((said, [form, own]) => said.replace(form, own), letters)
    .replace(/(?!\d)\p{Nd}/gu, inFigures)
    .replace(LOOSE_MARKS, (marked) => marked[0] + SILENT.repeat(marked.length - 1));
}

/** Each writing has digits of its own, "٤" or "४" for 4. Unicode has them in tens, from zero on. */
function inFigures(digit: string): string {
  const code = digit.codePointAt(0)!;
  let zero = code;
  while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero--;
  return String((code - zero) % 10);
}

/** Letters that are another one in some other form, each before that one. The last two pairs are what many fonts have for the Arabic "ه" and "ي". */
const FORMS = pairs('ςσıiðđ戸戶黒黑竜龍鹵卤\u06be\u0647\u06cc\u064a');
const FORM = new RegExp(`[${[...FORMS.keys()].join('')}]`, 'g');
/** A text that was taken apart, as it is compared. It keeps its length. */
const lower = (text: string) => text.toLowerCase().replace(FORM, (form) => FORMS.get(form)!);
/** For the bytes of a file, where most hyphens are in front of a number. */
export const squeeze = (text: string) => lower(apart(text)).replace(SKIPPED, '');

/** Writing without spaces between the words, and Korean, which hangs its "of" and "to" on the end of a name. */
const JOINED = '[\\p{scx=Hani}\\p{scx=Hira}\\p{scx=Kana}\\p{scx=Hang}\\p{scx=Thai}\\p{scx=Laoo}\\p{scx=Khmr}\\p{scx=Mymr}]';
/** A letter of any other, with its marks. */
const LETTER = `(?!${JOINED})[\\p{L}${UNREAD}]\\p{M}*`;

/** The words and numbers of a text. A short one must not begin or end in the middle of any. */
const WHOLE = new RegExp([
  // Digits one at a time, as in the boxes of a form, each as far from the last: 1 4 8 2 5.
  '\\p{Nd}(?<far>[ \\t]+)\\p{Nd}(?:\\k<far>\\p{Nd})+(?!\\p{Nd})',
  // A number in groups: a phone, which starts with a plus or a zero, an account by fours, and 1 482 113,50.
  '(?:\\+|0)\\p{Nd}+(?: \\p{Nd}+){2,}',
  '\\p{Nd}{4}(?: \\p{Nd}{4})+(?: \\p{Nd}{1,3})?(?!\\p{Nd})',
  '\\p{Nd}{1,3}(?: \\p{Nd}{3})+(?!\\p{Nd})(?:[.,]\\p{Nd}+)?',
  // A date or a phone: 2026-12-05. Of two numbers with a line between them, as in 482/2026, each is one of its own.
  '\\p{Nd}+(?<line>[/-])\\p{Nd}+(?:\\k<line>\\p{Nd}+)+',
  // A sum, a date, the time: 14.82, 5.12.2026, 10:30. But 482,00 is 482.
  "\\p{Nd}+(?:(?![.,٫]0{1,2}(?![\\p{Nd}.,٫]))[.,:'٫٬]\\p{Nd}+)*",
  // A syllable of Korean, which is three letters by now, and any other letter where nothing tells the words apart.
  `[\\u1100-\\u115f][\\u1160-\\u11a7]*[\\u11a8-\\u11ff]*|(?=${JOINED})\\p{L}\\p{M}*`,
  // Letters a little apart, as in a heading. A word may begin and end at any of them.
  `(?<apart>${LETTER}(?: ${LETTER})+)(?![\\p{L}\\p{M}${UNREAD}])`,
  // A word in the boxes of a form.
  `${LETTER}(?<wide>\\t+)${LETTER}(?:\\k<wide>${LETTER})+(?! ?[\\p{L}\\p{M}${UNREAD}])`,
  // A word. A capital after a small letter begins the next one, as in the names of files: ДоговорИво.
  '(?:\\p{Lu}\\p{M}*)+(?![\\p{Ll}\\p{M}])',
  `(?:\\p{Lu}\\p{M}*)?(?:(?!\\p{Lu})${LETTER})+`,
].join('|'), 'gu');
/**
 * In Arabic and Hebrew "and", "to" and "by" are a letter on the front of the next word: waw, lam and ba, vav, lamed and bet.
 * By their numbers, because editors show such letters in another order than they are written in.
 */
const FRONT = /^(?:[\u0648\u05d5]\t*)?(?:[\u0644\u0628\u05dc\u05d1]\t*)?/;
/** A number that is one group again and again: 482 482. */
const AGAIN = /^(\d{2,})(?:\D+\1)+$/;

/** What a page, a note or the name of a file says, made ready for looking into. */
export interface Said {
  /** Its letters taken apart, in the case and with the spaces they were written with. */
  text: string;
  /** The same as it is compared, and where in `text` each character of it is. */
  squeezed: string;
  from: number[];
  edges: Edges;
}

/** Where no word or number begins, and where none ends. Each place by the character after it. */
interface Edges {
  noStart: ReadonlySet<number>;
  noEnd: ReadonlySet<number>;
  /** Where one of the groups of "482 482" begins or ends. Whatever number that is, 482 is all it says, so there it counts as well. */
  again: ReadonlySet<number>;
}

export function read(written: string): Said {
  const text = apart(written);
  // Found out only once some text has its letters in here, and most of them never do.
  let from: number[] | undefined;
  let edges: Edges | undefined;
  return {
    text,
    squeezed: lower(text).replace(PASSED_OVER, ''),
    get from() {
      return (from ??= Array.from(text.matchAll(/[^\s\u034f-]/g), ({ index }) => index));
    },
    get edges() {
      return (edges ??= edgesOf(text));
    },
  };
}

function edgesOf(text: string): Edges {
  const [noStart, noEnd, again] = [new Set<number>(), new Set<number>(), new Set<number>()];
  for (const { 0: whole, index, groups } of text.matchAll(WHOLE)) {
    if (groups!.apart) continue;
    const front = FRONT.exec(whole)![0].length;
    const isAgain = AGAIN.test(whole);
    for (let at = 1; at < whole.length; at++) {
      noEnd.add(index + at);
      if (at > front) noStart.add(index + at);
      if (isAgain && /\D/.test(whole.slice(at - 1, at + 1))) again.add(index + at);
    }
  }
  return { noStart, noEnd, again };
}

/** Which piece each character of `text` comes from, if these are the pieces that were read as one. */
export function originsIn(pieces: string[]): number[] {
  // Most are single letters, and the same few of them come thousands of times.
  const lengths = new Map(Array.from(new Set(pieces), (piece) => [piece, apart(piece).length]));
  return pieces.flatMap((piece, index) => Array<number>(lengths.get(piece)!).fill(index));
}

/** Where a text is said: from which character of `said.text`, and before which. */
export function placesOf(said: Said, text: string): [from: number, to: number][] {
  const { text: own, squeezed: key } = read(text);
  const short = isShort(text);
  const isWhole = (from: number, to: number) => {
    const { noStart, noEnd, again } = said.edges;
    return (!noStart.has(from) || again.has(from)) && (!noEnd.has(to) || again.has(to)) && isSpacedLike(said.text, from, to, own);
  };
  const places: [number, number][] = [];
  for (let at = key ? said.squeezed.indexOf(key) : -1; at >= 0;) {
    const from = said.from[at]!;
    let to = said.from[at + key.length - 1]! + 1;
    while (said.text[to] === SILENT) to++;
    const found = !short || isWhole(from, to);
    if (found) places.push([from, to]);
    at = said.squeezed.indexOf(key, at + (found ? key.length : 1));
  }
  return places;
}

export const says = (said: Said, text: string): boolean => placesOf(said, text).length > 0;

/** The words and numbers that these characters are in, whole. */
export function wholeAround({ edges: { noStart, noEnd } }: Said, from: number, to: number): [from: number, to: number] {
  while (noStart.has(from)) from--;
  while (noEnd.has(to)) to++;
  return [from, to];
}

/** Those of them that are whole, without what is cut off from others at either end. */
export function wholeWithin({ edges: { noStart, noEnd } }: Said, from: number, to: number): [from: number, to: number] {
  if (noStart.has(from)) while (noEnd.has(from)) from++;
  if (noEnd.has(to)) while (noStart.has(to)) to--;
  return [from, to];
}

const IN_PART = `[\\p{L}\\p{M}\\p{N}${UNREAD}]`;
const PART = `${IN_PART}+`;
/** What is between the parts of a word or a number that is divided at the end of a line. Portuguese and Polish write a hyphen of its own twice. */
const DIVISION = '-[^\\S\\n]*\\n[\\s-]*';
const [BEGUN, GOING_ON] = [new RegExp(`(?<!${IN_PART})(?:${PART}${DIVISION})+$`, 'u'), new RegExp(`^(?:${DIVISION}${PART})+`, 'u')];

/** These characters, and the rest of the word that begins in the line before them or goes on in the next one. */
export function withDivided({ text }: Said, from: number, to: number): [from: number, to: number] {
  const isSign = (at: number) => !/[\p{L}\p{M}\p{N}\ufffd]/u.test(text[at]!);
  let [first, end] = [from, to];
  while (first < end && isSign(first)) first++;
  while (first < end && isSign(end - 1)) end--;
  const [before, after] = [BEGUN.exec(text.slice(Math.max(0, first - AROUND), first)), GOING_ON.exec(text.slice(end, end + AROUND))];
  return [before ? first - before[0].length : from, after ? end + after[0].length : to];
}

const JOINED_LINES = new RegExp(`${JOINED}\\p{M}*\\n${JOINED}`, 'u');
/** Whether a name can go on in the next line and nothing says so. In writing without spaces a line ends anywhere. */
export const mayGoOn = (line: string, next: string): boolean => JOINED_LINES.test(`${line}\n${next}`);

/** Two texts are looked for as one if they have the same key. */
export const keyOf = (text: string): string => (isShort(text) && !isSetApart(text) ? spaced(apart(text)) : read(text).squeezed);

/** Three letters or digits with a space after each, two with a wide one, or letters one under another. */
const SET_APART = /^\S\p{M}*(?:(?: +\S\p{M}*){2,}|(?:\t+\S\p{M}*){2,}|\t{1,2}\S\p{M}*|(?:\n\p{L}\p{M}*){2,})$/u;
export const isSetApart = (text: string): boolean => SET_APART.test(apart(text));

const BETWEEN_WORDS = new RegExp(`(${LETTER}) (?=${LETTER})|(\\p{Nd}) (?=\\p{Nd})`, 'gu');
/** A text with the spaces that say something: not those next to a sign, between a letter and a digit, or in writing that has none. */
const spaced = (text: string) => lower(text).replace(/[\v\u034f]+/g, '').replace(/\s+/g, ' ').replace(BETWEEN_WORDS, '$1$2\t').replace(/ /g, '');

/**
 * Whether a place is spaced like the text that is looked for: "и да" is two words, and not "Ида". Where the letters are set
 * apart, a space says nothing, and "И в о" is "Иво". But "ж и в о т а" has no "Иво" in it either: a name does not begin with a
 * small letter in the middle of others.
 */
function isSpacedLike(text: string, from: number, to: number, own: string): boolean {
  const place = text.slice(from, to);
  if (spaced(place) === spaced(own)) return true;
  const isApart = SET_APART.test(place) || SET_APART.test(own);
  if (!isApart && !isLoose(text, from, to)) return false;
  const [before, after] = [text.slice(Math.max(0, from - AROUND), from), text.slice(to, to + AROUND)];
  // The space on either side of a word is at least as wide as those inside it.
  const inside = Math.max(...place.split(/[^\t]+/).map((tabs) => tabs.length));
  const outside = [/[\p{L}\p{N}\ufffd]\p{M}* *(\t*)$/u.exec(before), /^ *(\t*)[\p{L}\p{N}\ufffd]/u.exec(after)];
  if (outside.some((side) => side && side[1]!.length < inside)) return false;
  if (!/^\p{Lu}/u.test(own) || /^\p{Lu}/u.test(place)) return true;
  return isApart && !/(?:^|[^\p{L}\p{M}\p{N}\p{Cs}])\p{L}\p{M}*[ \n]$/u.test(before);
}

/** What ends a line, or a part of one that has nothing to do with the rest. */
const APART_FROM = /[\t\n\v\f\0]/;
/** How far around a place it is looked. */
const AROUND = 60;
/**
 * Whether the letters of a line are set apart so little that some still touch: "П ОД П И С : И ВО". Then it has about as many
 * words as letters. Two letters are in most of such lines by chance, so they have to be at an end of it.
 */
export function isLoose(text: string, from: number, to: number): boolean {
  const before = text.slice(Math.max(0, from - AROUND), from).split(APART_FROM).at(-1)!;
  const after = text.slice(to, to + AROUND).split(APART_FROM)[0]!;
  const [place, line] = [text.slice(from, to), before + text.slice(from, to) + after];
  const words = line.match(/[\p{L}\p{N}\ufffd][\p{L}\p{M}\p{N}\ufffd]*/gu) ?? [];
  // With their marks put back on. Those that are left are vowels, which count: many words of Hindi are one letter with its vowel.
  const letters = words.join('').replace(SKIPPED, '').normalize('NFC').length;
  if (APART_FROM.test(place) || /\p{Nd}{2}/u.test(line) || letters >= words.length * 2) return false;
  return !/^\p{L}\p{M}*\s+\p{L}\p{M}*$/u.test(place) || ![before, after].every((side) => /[\p{L}\p{N}]/u.test(side));
}
