/** What the worker of pdf.js has found out about a font, as far as it is about which letters there are. */
interface Facts {
  /** The names of letters by their codes, as the file has them in an /Encoding of the font. */
  differences: Map<number, string>;
  /** The /Encoding that they belong to, if it is one that every program knows. */
  baseEncodingName: string | null;
  defaultEncoding: string[];
  /** The names that are in the font itself. */
  builtInEncoding?: string[];
  hasIncludedToUnicodeMap: boolean;
  /** The shape of each code, if they are in a list of their own. */
  cidToGidMap?: Map<number, number>;
  isInternalFont?: boolean;
}

interface Font extends Facts {
  name: string;
  missingFile: boolean;
  composite: boolean;
  isType3Font: boolean;
  toUnicode: { has: (code: number) => boolean; get: (code: number) => string | undefined };
  /** Has the codes for which there is something to draw. */
  toFontChar: Map<number, unknown>;
  widths: Record<number, number | undefined>;
  _charToGlyph: (code: number, isSpace?: boolean) => Glyph;
}

interface Glyph {
  /** The letter that it stands for, and the one by which the font knows its shape. */
  unicode: string;
  fontChar: string;
  /** Without this nothing is drawn, if the file has the font. */
  isInFont: boolean;
  /** A second shape over the first one. */
  accent: object | null;
  /** What the drawing of a letter is called, in a font of drawings. */
  operatorListId?: string | number;
}

/** Where pdf.js keeps the parts of a font, each under its name. */
interface Parts {
  get: (name: string) => unknown;
}

interface FontReader {
  extractDataStructures: (...given: unknown[]) => Promise<Facts>;
  translateFont: (given: { dict: Parts }) => Promise<Font>;
  /** The letters that have these names, by the same numbers. */
  _simpleFontToUnicode: (given: { composite: false; defaultEncoding: string[]; baseEncodingName: null; differences: Map<number, string> }) => Map<number, string>;
}

/** What knows the shapes in the file of a font. It gives each of them once, as numbers, and `null` from then on. */
interface Shapes {
  create: (font: Font, isWhole: boolean) => { getPath: (letter: string) => ArrayBuffer | null };
}

/**
 * Whether the codes that a font has letters for only count them. They follow one another then without a gap, from 1 or from 33
 * on. No text needs just the first signs of a keyboard, one as well as the other. Goes into the worker as well, see below.
 */
export function areCounted(isHere: (code: number) => boolean, widthOf: (code: number) => number | undefined, isPart: boolean): boolean {
  /** Programs pass over these, because many a reader takes them for a space or for the end of a line. */
  const PASSED_OVER = [9, 10, 13, 32, 127, 160, 173];
  const here = Array.from({ length: 255 }, (_, index) => index + 1).filter(isHere);
  const [first = 255, last = 255] = [here[0], here.at(-1)];
  const gaps = Array.from({ length: last - first }, (_, index) => first + index).filter((code) => !isHere(code) && !PASSED_OVER.includes(code));
  // Every sign of a keyboard: that is a whole font, or what a long text needs of one.
  const isWhole = last === 126 || (last > 126 && !isPart);
  // The space can have a number of its own among the others. It has a width, but nothing to draw.
  return first <= 33 && !isWhole && (gaps.length === 0 || (gaps.length === 1 && Number(widthOf(gaps[0]!)) > 0));
}

/**
 * Whether the drawing of a letter only says how wide it is, as that of a space does. Its first hundred characters are enough to
 * tell: there are never so many of them then. Goes into the worker as well, see below.
 */
export function isOnlyRoom(commands: string): boolean {
  return commands.length < 100 && /^(?:[\s\d.+-]*d[01])?[\sqQ]*$/.test(commands);
}

/**
 * Has pdf.js read "\ufffd" where a font in the file does not say which letter it draws. By itself it takes the number of the
 * letter for the letter. But many programs put only those letters into a font that a document needs, and number them as they
 * come, from 1 on or from 33 on: "Иван" is then read as `!"#$`. Whoever looks for what is read like that does not find it
 * anywhere, and never learns that nobody has looked for "Иван".
 *
 * A font says which letters it has with a table, with their names, or by being one of a collection that every program knows.
 * Where it says nothing of that, its numbers are mostly still those that letters have everywhere, such as 65 for A. They are
 * not if they only count the letters.
 *
 * Many a file says it of every letter but the space. There is nothing to see of it, so its program did not mind. But "Иван
 * Петров" would be "Иван\ufffdПетров" then, and nobody who looks for the name would find it. So where a file does not say what
 * something is, and there is nothing to see of it, it is read as a space. It says nothing either if it has a character there that
 * no writing has, such as U+0003 or U+F020. But some of these stand for an old figure or a small capital in any document: Adobe has
 * given each of them a name once, and pdf.js reads the name as that character. They are read as the figure or the letter.
 *
 * A hyphen that is there only because a word did not fit in its line can have a sign of its own. pdf.js leaves that out of the
 * text, as if it could not be seen, and nobody could tell a part of a word from a word. So it is read as what it looks like.
 * It leaves out all that is called a space as well. Some files call every letter that, to keep others from copying the text. So
 * what is called a space and has a shape is read as "\ufffd" too.
 *
 * A letter that the font has in more than one shape can have a name like `eight.oldstyle` or `p.sc`, and some that are written
 * together one like `f_j`. pdf.js does not know these names, and takes the number of the letter again. They are read as what
 * the parts of the name say. So are others that it does not know, by a list of what they stand for (`NAMED`).
 *
 * What is drawn stays as it is. This runs in the worker, after pdf.js, and goes there as text, so it can use nothing from
 * outside but what it is given: `ByNumber`, the table that pdf.js makes up for a font with two bytes for each letter that has
 * none, `shapesOf`, which reads the file of a font, `doCount`, which is `areCounted`, `isRoom`, which is `isOnlyRoom`, and the list.
 */
export function markUnnamed(
  { prototype }: { prototype: FontReader }, ByNumber: new () => unknown, shapesOf: Shapes, doCount: typeof areCounted, isRoom: typeof isOnlyRoom,
  list: [name: string, meaning: string][],
): void {
  const meanings = new Map(list);
  /** `g12`, `G1F`, `a65` and `cid34` only count the shapes. In `uni0416` and `afii10024` the number is that of a letter. */
  const isWord = (name: string) => meanings.has(name) || !/\d|^G[\dA-F]{2}$/.test(name) || /^(uni|u|afii)[\dA-F]{4}/.test(name);
  /** What pdf.js takes names for, by the same numbers. */
  const lettersOf = (names: string[] | Map<number, string>) =>
    prototype._simpleFontToUnicode({ composite: false, defaultEncoding: [], baseEncodingName: null, differences: new Map(names.entries()) });

  const numbers = lettersOf(list.map(([name]) => name));
  /** What the characters that no writing has stand for, if pdf.js has one of them for the name. */
  const named = new Map(list.flatMap(([, meaning], index) => (/^\p{Co}$/u.test(numbers.get(index) ?? '') ? [[numbers.get(index)!, meaning]] : [])));

  /** What pdf.js leaves out of the text. */
  const isBlank = (letter: string) => /^[\s\p{Cf}]*$/u.test(letter);
  /** What a file can have in place of a letter without saying anything of it. */
  const isNothing = (letter: string) => /^[\0-\x08\x0e-\x1f\x7f-\x9f\p{Co}\p{NChar}\ufffd]*$/u.test(letter);

  const factsOf = new WeakMap<object, Facts>();
  const { extractDataStructures, translateFont } = prototype;
  prototype.extractDataStructures = async function (...given) {
    const facts = await extractDataStructures.apply(this, given);
    // The font gets this very list of names, and nothing else of it.
    factsOf.set(facts.differences, facts);
    return facts;
  };

  prototype.translateFont = async function (given) {
    const font = await translateFont.call(this, given);
    const { differences, defaultEncoding, toUnicode, toFontChar, widths, _charToGlyph } = font;
    const facts = factsOf.get(differences);
    if (!facts) return font;
    const { baseEncodingName, builtInEncoding = [], cidToGidMap, hasIncludedToUnicodeMap: hasTable, isInternalFont } = facts;

    let isKnown: (code: number) => boolean;
    const variants = new Map<number, string>();
    if (font.missingFile || isInternalFont) {
      // Another font is drawn in the place of one that is not in the file, and what is seen is what is read.
      isKnown = () => true;
    } else if (font.composite) {
      // A program that looks up the shape of each code can take the letters themselves for codes. Shapes that are counted have
      // the first numbers too, which are no letters.
      const areLetters = !(toUnicode instanceof ByNumber) || hasTable
        || (cidToGidMap !== undefined && !Array.from({ length: 31 }, (_, index) => index + 1).some((code) => ![9, 10, 13].includes(code) && cidToGidMap.get(code)));
      isKnown = (code) => areLetters && toUnicode.has(code);
    } else {
      const names = new Map<number, string>();
      const add = (name: string, code: number) => (name === '' || name === '.notdef' ? names.delete(code) : names.set(code, name));
      builtInEncoding.forEach(add);
      if (baseEncodingName) defaultEncoding.forEach(add);
      differences.forEach(add);
      const known = lettersOf(names);
      for (const [code, name] of names) {
        // Without a table pdf.js can have something for a code and not know the name: the letter that most fonts have there. And with a
        // table that lacks the code, it takes that for the letter, also if it does know the name.
        if (hasTable ? toUnicode.has(code) || (known.has(code) && !meanings.has(name)) : known.has(code)) continue;
        const parts = meanings.has(name) ? [name] : name.split('.')[0]!.split('_');
        if (!parts.every(isWord)) continue;
        const letters = lettersOf(parts);
        const read = parts.map((part, index) => meanings.get(part) ?? letters.get(index));
        if (read.every(Boolean)) variants.set(code, read.join(''));
      }
      // In a TrueType font the shapes tell which codes there are, in any other one the names of the shapes.
      const isHere = (code: number) => (font.isType3Font || builtInEncoding.length > 0 ? names.has(code) : toFontChar.has(code) && Number(widths[code]) > 0);
      // Six letters in front of its name mark a part of a font.
      const isCounted = doCount(isHere, (code) => widths[code], /^[A-Z]{6}\+/.test(font.name));
      // A name that pdf.js does not know says nothing either, and the number would be taken for the letter.
      const isNamed = (code: number) => names.has(code) && isWord(names.get(code)!) && (toUnicode.has(code) || variants.has(code));
      isKnown = (code) => !isCounted || (code === 32 && !isHere(code)) || (hasTable && toUnicode.has(code)) || isNamed(code);
    }

    let shapes: ReturnType<Shapes['create']> | undefined;
    const looks = new Map<string | number, boolean | undefined>();
    /** Whether there is anything to see of a letter. Undefined where that cannot be told. */
    const look = ({ fontChar, isInFont, accent, operatorListId = '' }: Glyph): boolean | undefined => {
      // Another font is drawn, by the letter that it has there.
      if (font.missingFile) return !isBlank(fontChar);
      try {
        if (font.isType3Font) {
          const drawing = (given.dict.get('CharProcs') as Parts).get(`${operatorListId}`) as { getString: (length: number) => string } | undefined;
          return drawing && !isRoom(drawing.getString(100)) ? undefined : false;
        }
        if (!isInFont || accent) return isInFont;
        // Not by means of those that the font has for pdf.js, which would miss then what was given to us.
        shapes ??= shapesOf.create(font, true);
        const path = shapes.getPath(fontChar);
        // The end of a shape is one number, or four with the place where it starts. They take up to 4 bytes each.
        return path ? path.byteLength > 16 : undefined;
      } catch {
        return undefined; // pdf.js cannot draw it either.
      }
    };
    const isSeen = (glyph: Glyph): boolean | undefined => {
      const shape = glyph.operatorListId ?? glyph.fontChar;
      if (!looks.has(shape)) looks.set(shape, look(glyph));
      return looks.get(shape);
    };

    /** What a letter is read as. */
    const readingOf = (code: number, glyph: Glyph): string => {
      const letter = variants.get(code) ?? named.get(glyph.unicode) ?? glyph.unicode;
      const isSaid = isKnown(code) && (variants.has(code) || Boolean(toUnicode.get(code))) && !isNothing(letter);
      if (!isSaid && isSeen(glyph) === false) return ' ';
      if (!isKnown(code) || (isBlank(letter) && letter !== '\u00ad' && (isSeen(glyph) ?? !isSaid))) return '\ufffd';
      return letter === '\u00ad' ? '-' : letter.replace(/[\0-\x08\x0e-\x1f\x7f-\x9f]/g, '\ufffd');
    };

    const done = new WeakSet<Glyph>();
    font._charToGlyph = function (code, isSpace) {
      const glyph = _charToGlyph.call(this, code, isSpace);
      // pdf.js gives the same one whenever it comes up again.
      if (!done.has(glyph)) glyph.unicode = readingOf(code, glyph);
      done.add(glyph);
      return glyph;
    };
    return font;
  };
}
