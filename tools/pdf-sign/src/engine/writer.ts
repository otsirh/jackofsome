import { PDFOperator, type PDFDocument, type PDFFont } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import { DIRECTION_MARK, plainText } from './characters.ts';
import { asSeen, bidi } from './direction.ts';
import { padded, u16 } from './font-file.ts';
import { marksFont } from './marks.ts';
import { compose, fontOrder, inRange, type DrawingFontId, type FontId } from './scripts.ts';
import { mendSyllables, type Engine } from './syllables.ts';
import type { Reach } from './text.ts';

/*
 * pdf-lib writes a string as a plain row of glyphs in one font. That is not
 * enough for Arabic and Hindi, where glyphs are moved around each other, for
 * lines that mix directions, or for text that needs several fonts. So lines
 * are laid out here and written with exact positions.
 */

/** A shape of the font. All measures here are in units of the font. */
interface Shape { id: number; codePoints: number[]; advanceWidth: number; _getContours(): { x: number; y: number }[][] }
/** A shape, and how far it is moved. */
interface Part { id: number; x: number; y: number }
/** A glyph as it goes into the file: the shapes it is made of, and the text that all of them stand for together. */
interface Glyph { id: number; parts: Part[]; advanceWidth: number; codePoints: number[] }
interface Subset {
  /** What goes into the file. The place in this list is the code of a glyph. */
  glyphs: number[];
  /** The codes of the shapes that are in there as they are. */
  mapping: Record<number, number>;
  glyf: Uint8Array[];
  loca: { offsets: number[] };
  hmtx: { metrics: { advance: number; bearing: number }[] };
  offset: number;
  includeGlyph(glyph: number | Glyph): number;
  _addGlyph(id: number): number;
}
/** A shape on its way through fontkit. */
interface GlyphInfo { id: number; codePoints: number[]; isMark: boolean; ligatureComponent: number | null; markAttachment: number | null }
/** What puts the signs on the letters. */
interface Positioning {
  /** The features that the font has for the script of the text. */
  features: Record<string, unknown>;
  glyphs: GlyphInfo[];
  glyphIterator: { index: number };
  coverageIndex(coverage: unknown, id: number): number;
  applyFeatures(features: string[], glyphs: GlyphInfo[], positions: unknown[]): void;
  applyLookup(type: number, table: { baseCoverage?: unknown; ligatureCoverage?: unknown; ligatureArray?: unknown[][] }): boolean;
}
interface FontkitFont {
  unitsPerEm: number;
  head: Record<'xMin' | 'yMin' | 'xMax' | 'yMax', number>;
  maxp: Record<'maxComponentPoints' | 'maxComponentContours' | 'maxComponentElements' | 'maxComponentDepth', number>;
  hasGlyphForCodePoint(code: number): boolean;
  glyphForCodePoint(code: number): { id: number };
  layout(text: string, features?: unknown, script?: unknown, language?: unknown, direction?: 'ltr' | 'rtl'): {
    glyphs: Omit<Shape, '_getContours'>[];
    positions: { xAdvance: number; xOffset: number; yOffset: number }[];
  };
  getGlyph(id: number, codePoints?: number[]): Shape;
  createSubset(): Subset;
  _layoutEngine: { engine?: Engine & { GPOSProcessor: Positioning | null } };
}

/** Glyphs from left to right, and where each of them starts. */
interface ShapedRun { glyphs: Glyph[]; places: number[]; width: number }

/** Everything that identifies the font inside the PDF, plus what is needed to lay text out with it. */
interface LoadedFont {
  pdf: PDFFont;
  has(code: number): boolean;
  shape(text: string, rtl: boolean): ShapedRun;
  /** A glyph with nothing to see in it. */
  blank(text: string, advanceWidth: number): Glyph;
  /** How far down a glyph goes, and how far up. */
  edges(glyph: Glyph): [bottom: number, top: number];
  /** Glyph codes as hex, four digits each. Using a glyph is what puts it in the file. */
  encode(glyphs: Glyph[]): string;
  /** Font units to thousandths of the font size. */
  unit: number;
}

interface Run extends ShapedRun { font: LoadedFont }
export interface Line {
  runs: Run[];
  /** For a font size of 1. */
  width: number;
  rtl: boolean;
}

/** It picks one of the forms that a font has for the character before it. By itself it is in no font. */
const SELECTOR = /\p{VS}/u;
/** Accents and joiners belong to the letter before them, and take no room of their own. */
const ATTACHED = /[\p{M}\u200c\u200d]/u;

async function embed(doc: PDFDocument, bytes: Uint8Array): Promise<LoadedFont> {
  const font = (fontkit as unknown as { create(data: Uint8Array): FontkitFont }).create(bytes);
  mendSigns(font);
  mendSyllables(font);
  const layout = font.layout.bind(font);
  const getGlyph = font.getGlyph.bind(font);
  // pdf-lib asks the font to lay out each string it encodes. Handing it glyphs
  // that are already laid out leaves it the parts it is good at: the subset,
  // the widths and the map back to Unicode.
  let next: Glyph[] = [];
  font.layout = () => ({ glyphs: next, positions: [] });
  // A shape that is part of a glyph here can have parts itself.
  font.maxp.maxComponentDepth++;

  // That map has one text per glyph, but one shape can stand for several letters, and many a letter takes several
  // shapes: an Arabic one is a body with dots and vowel signs. For a dot without a text of its own, some programs
  // make up a character, and then the word cannot be found. So the glyphs are put together here.
  const made: Glyph[] = [];
  const known = new Map<string, Glyph>();
  const make = (parts: Part[], advanceWidth: number, text: string): Glyph => {
    const key = JSON.stringify([parts, advanceWidth, text]);
    let glyph = known.get(key);
    if (!glyph) {
      glyph = { id: made.length, parts, advanceWidth, codePoints: Array.from(text, (char) => char.codePointAt(0)!) };
      made.push(glyph);
      known.set(key, glyph);
    }
    return glyph;
  };

  const createSubset = font.createSubset.bind(font);
  font.createSubset = () => {
    const subset = createSubset();
    const include = subset.includeGlyph.bind(subset);
    const copy = subset._addGlyph.bind(subset);
    const codes = new Map<number, number>();
    subset.includeGlyph = (glyph) => {
      if (typeof glyph === 'number') return include(glyph);
      let code = codes.get(glyph.id);
      if (code === undefined) {
        codes.set(glyph.id, (code = subset.glyphs.push(PUT_TOGETHER + glyph.id) - 1));
        // From there it can be a part of others too.
        if (isPlain(glyph)) subset.mapping[glyph.parts[0]!.id] ??= code;
      }
      return code;
    };
    // fontkit copies the shapes at the end, one by one, and goes on for as long as new ones are included.
    subset._addGlyph = (id) => {
      if (id < PUT_TOGETHER) return copy(id);
      const glyph = made[id - PUT_TOGETHER]!;
      if (isPlain(glyph)) copy(glyph.parts[0]!.id);
      else {
        const { bytes, left } = compound(glyph.parts, font, include);
        subset.glyf.push(bytes);
        subset.loca.offsets.push(subset.offset);
        subset.hmtx.metrics.push({ advance: 0, bearing: left });
        subset.offset += bytes.length;
      }
      subset.hmtx.metrics.at(-1)!.advance = glyph.advanceWidth;
      return subset.glyf.length - 1;
    };
    return subset;
  };

  doc.registerFontkit({ create: () => font } as unknown as Parameters<PDFDocument['registerFontkit']>[0]);
  const pdf = await doc.embedFont(bytes, { subset: true });
  return {
    pdf,
    has: (code) => font.hasGlyphForCodePoint(code),
    shape(text, rtl) {
      // fontkit remembers a glyph with the text it first stood for; here each use keeps its own.
      font.getGlyph = (id, codePoints = []) => Object.create(getGlyph(id), { codePoints: { value: codePoints } }) as Shape;
      const run = layout(text, undefined, undefined, undefined, rtl ? 'rtl' : 'ltr');
      font.getGlyph = getGlyph;

      let width = 0;
      const shapes = run.glyphs.map(({ id, codePoints, advanceWidth }, index) => {
        const { xAdvance, xOffset, yOffset } = run.positions[index]!;
        width += xAdvance;
        // In Bengali the font makes some letters wider, and draws the line above them that much longer. Written as a move
        // of its own, so much room would be a space to other programs. Less than that is for letters that go together badly.
        const isWidened = xAdvance - advanceWidth > font.unitsPerEm / 20;
        return { id, codePoints, width: isWidened || xAdvance === 0 ? xAdvance : advanceWidth, x: width - xAdvance + xOffset, y: yOffset };
      });
      // In the order they are written, a letter comes before its dots and signs.
      const letters: (typeof shapes)[] = [];
      for (const shape of rtl ? shapes.reverse() : shapes) {
        const isAttached = shape.width === 0 || shape.codePoints.length === 0;
        // Where a joiner was, fontkit leaves a space without a width.
        if (isAttached && shape.codePoints[0] === 0x20) continue;
        if (isAttached && letters.length > 0) letters.at(-1)!.push(shape);
        else letters.push([shape]);
      }

      const glyphs: Glyph[] = [];
      const places: number[] = [];
      const put = (place: number, glyph: Glyph) => {
        places.push(place);
        glyphs.push(glyph);
      };
      const texts = readingOrder(text, letters.map((letter) => letter.flatMap(({ codePoints }) => codePoints)));
      const read: { letter: typeof shapes; text: string }[] = [];
      for (const [index, letter] of letters.entries()) {
        // For a sign without a letter the font draws a circle, which nobody wrote.
        if (!texts[index] && read.length > 0) for (const shape of letter) read.at(-1)!.letter.push(shape);
        else read.push({ letter, text: texts[index]! });
      }
      for (const { letter, text } of rtl ? read.reverse() : read) {
        const wide = letter.filter((shape) => shape.width > 0);
        const [start] = edges((wide.length > 0 ? wide : letter).map(({ x }) => x));
        const end = wide.reduce((x, shape) => x + shape.width, start);
        // Programs turn a line from right to left around character by character. Some do the same with the text of a
        // glyph and some do not, so there each character has a glyph. All but the first are empty. Those of letters
        // that share one shape are next to each other: of two equal ones in the same place, one is taken for bold print.
        const [first = '', ...others] = rtl ? Array.from(text) : [text];
        const share = Math.floor((end - start) / (1 + others.filter((char) => !ATTACHED.test(char)).length));
        let x = start;
        for (const char of others.reverse()) {
          const room = ATTACHED.test(char) ? 0 : share;
          put(x, make([], room, char));
          x += room;
        }
        put(x, make(drawable(letter.map((shape) => ({ id: shape.id, x: shape.x - x, y: shape.y }))), end - x, first));
      }
      return { glyphs, places, width };
    },
    blank: (text, advanceWidth) => make([], advanceWidth, text),
    edges: ({ parts }) => edges(parts.flatMap(({ id, y }) => getGlyph(id)._getContours().flat().map((point) => point.y + y))),
    encode(glyphs) {
      next = glyphs;
      return pdf.encodeText('').asString();
    },
    unit: 1000 / font.unitsPerEm,
  };
}

/**
 * Puts right how fontkit finds the letter that a sign goes onto, and the place on it: lookups 4 and 5 in its
 * `GPOSProcessor.js`. HarfBuzz, which lays out text in most browsers, does it as here.
 */
function mendSigns(font: FontkitFont): void {
  const positioning = font._layoutEngine.engine?.GPOSProcessor;
  if (!positioning) return;
  // What keeps letters apart or joins them, and what keeps signs in their order, has done its work by now. fontkit would
  // take it for the letter. After what joins, only the scripts of India have signs that go back to the letter before it.
  const applyFeatures = positioning.applyFeatures.bind(positioning);
  /** Where the last letter before each shape is. */
  let letterBefore: number[] = [];
  positioning.applyFeatures = (features, glyphs, positions) => {
    const unseen = [0x34f, 0x200c, ...(positioning.features.abvm ? [0x200d] : [])];
    const isSeen = (_: unknown, index: number) => !unseen.includes(glyphs[index]!.codePoints[0]!);
    const seen = glyphs.filter(isSeen);
    let last = -1;
    letterBefore = seen.map(({ isMark }, index) => {
      const before = last;
      if (!isMark) last = index;
      return before;
    });
    applyFeatures(features, seen, positions.filter(isSeen));
  };
  const applyLookup = positioning.applyLookup.bind(positioning);
  positioning.applyLookup = (type, table) => {
    if (type === 4 || type === 5) {
      const { glyphs, glyphIterator: { index } } = positioning;
      const letter = glyphs[letterBefore[index]!];
      if (!letter) return false;
      // Of the shapes that one letter is drawn with, fontkit goes back to the first, even if the font has the place for
      // the sign on a later one.
      if (type === 4 && positioning.coverageIndex(table.baseCoverage, letter.id) >= 0) letter.ligatureComponent = 0;
      // On a shape of several letters, the font has places for the signs of each. fontkit counts the characters instead,
      // which can be more: the word for God in Arabic has places on four letters, and with its inner signs it is written
      // with six characters. For a sign at its end, fontkit read past the last place and failed. What the characters are
      // is not needed any more: the text of the shape has been taken from them before.
      const places = type === 5 && table.ligatureArray![positioning.coverageIndex(table.ligatureCoverage, letter.id)];
      if (places) letter.codePoints = places.map(() => 0);
      // fontkit looks for the letter from each sign back, past all the others. With a hundred thousand of them on one letter
      // that would take most of a minute. So for that long the letter stands right before the sign.
      const [sign, before] = [glyphs[index]!, glyphs[index - 1]!];
      glyphs[index - 1] = letter;
      const isPlaced = applyLookup(type, table);
      glyphs[index - 1] = before;
      if (isPlaced && sign.markAttachment === index - 1) sign.markAttachment = letterBefore[index]!;
      return isPlaced;
    }
    return applyLookup(type, table);
  };
}

/** The ids of the glyphs that are put together here come after all that a font can have. */
const PUT_TOGETHER = 0x10000;
/**
 * A letter can have any number of signs on it, and a glyph cannot. Those that are in the same place look like one. And all
 * measures in a font have 16 bits. What is stacked higher than that, which is many times the height of a letter, would come
 * out somewhere else.
 */
function drawable(parts: Part[]): Part[] {
  const near = parts.filter(({ x, y }) => Math.abs(x) < 0x6000 && Math.abs(y) < 0x6000);
  return [...new Map(near.map((part) => [`${part.id} ${part.x} ${part.y}`, part])).values()];
}

/** Nothing but a shape as the font has it. */
const isPlain = ({ parts: [part, ...others] }: Glyph) => part !== undefined && others.length === 0 && part.x === 0 && part.y === 0;

/**
 * A glyph that is made of others, the way a TrueType font has it, and how far to the left it reaches.
 * https://learn.microsoft.com/typography/opentype/spec/glyf#composite-glyph-description
 */
function compound(parts: Part[], font: FontkitFont, codeOf: (id: number) => number): { bytes: Uint8Array; left: number } {
  const drawn = parts.map((part) => ({ ...part, contours: font.getGlyph(part.id)._getContours() })).filter(({ contours }) => contours.length > 0);
  if (drawn.length === 0) return { bytes: new Uint8Array(), left: 0 };
  const points = drawn.flatMap(({ x, y, contours }) => contours.flat().map((point) => ({ x: point.x + x, y: point.y + y })));
  const [left, right] = edges(points.map(({ x }) => x));
  const [bottom, top] = edges(points.map(({ y }) => y));

  // The font says how large its glyphs can be, and programs make room for them by that.
  const { head, maxp } = font;
  [head.xMin, head.xMax] = edges([head.xMin, head.xMax, left, right]);
  [head.yMin, head.yMax] = edges([head.yMin, head.yMax, bottom, top]);
  maxp.maxComponentPoints = Math.max(maxp.maxComponentPoints, points.length);
  maxp.maxComponentContours = Math.max(maxp.maxComponentContours, drawn.flatMap(({ contours }) => contours).length);
  maxp.maxComponentElements = Math.max(maxp.maxComponentElements, drawn.length);

  const [IN_WORDS, BY_OFFSET, MORE_TO_COME] = [1, 2, 0x20];
  return {
    left,
    bytes: Uint8Array.from(padded(u16(
      -1, left, bottom, right, top,
      ...drawn.flatMap(({ id, x, y }, index) => [IN_WORDS | BY_OFFSET | (index < drawn.length - 1 ? MORE_TO_COME : 0), codeOf(id), x, y]),
    ))),
  };
}

// A letter with its signs can have more of anything than a call takes as its arguments, which in Chromium is about 120,000.
const textOf = (codePoints: number[]) => codePoints.map((code) => String.fromCodePoint(code)).join('');
function edges(values: number[]): [least: number, most: number] {
  let [least, most] = [Infinity, -Infinity];
  for (const value of values) [least, most] = [Math.min(least, value), Math.max(most, value)];
  return [least, most];
}

/**
 * What fontkit makes of a character: it takes a vowel sign apart that goes on two sides of a letter. Unicode has the parts
 * of all of them but the Khmer ones, which have the left side in common.
 */
const partsOf = (char: string): string[] => [...(/[\u17be-\u17c0\u17c4\u17c5]/.test(char) ? `\u17c1${char}` : char.normalize('NFKD'))];

/**
 * The text of each letter with all that is attached to it, out of the text they were laid out from. In Hindi some signs
 * are drawn before the letter they follow. For text to be found and copied as written, the letters of such a group share
 * out its characters in the order they are written.
 */
function readingOrder(text: string, letters: number[][]): string[] {
  // A joiner stays with the character before it.
  const written = text.match(/[^\u034f\u200c\u200d][\u034f\u200c\u200d]*/gu) ?? [];
  const parts = written.map((char) => partsOf(Array.from(char)[0]!));
  const known = new Set(parts.flat());
  const result: string[] = [];
  // A group is some letters, and the characters from `start` to `end`. Both are counted as they come: a text can be a letter
  // with a hundred thousand signs on it, and going over all of them again for each one would take minutes.
  let [size, start, end] = [0, 0, 0];
  /** How many parts the letters have that the characters do not, by part and in all. Below zero it is the other way round. */
  const uneven = new Map<string, number>();
  let more = 0;
  const count = (part: string, by: 1 | -1) => {
    const now = (uneven.get(part) ?? 0) + by;
    if (now === 0) uneven.delete(part);
    else uneven.set(part, now);
    more += by;
  };
  for (const [index, codePoints] of letters.entries()) {
    size++;
    for (const code of codePoints) {
      // What the font draws can have a character that is not in the text, and none for a joiner.
      for (const part of String.fromCodePoint(code).normalize('NFKD')) if (known.has(part)) count(part, 1);
    }
    for (; more > 0 && end < parts.length; end++) for (const part of parts[end]!) count(part, -1);
    if (index === letters.length - 1) end = written.length;
    else if (end === start || uneven.size > 0) continue;
    for (; size > 1; size--) {
      // With its marks: some programs give a glyph no width if it stands for nothing else.
      let next = Math.min(start + 1, end);
      while (end - next >= size && /^\p{Mn}/u.test(written[next]!)) next++;
      result.push(written.slice(start, next).join(''));
      start = next;
    }
    result.push(written.slice(start, end).join(''));
    start = end;
    size = 0;
  }
  return result;
}

export class TextWriter {
  private readonly fonts = new Map<DrawingFontId, LoadedFont>();
  private readonly lines = new Map<string, Line>();

  private constructor(
    private readonly doc: PDFDocument,
    private readonly load: (id: FontId) => Promise<Uint8Array>,
    private readonly lang: string,
  ) {}

  static async create(doc: PDFDocument, load: (id: FontId) => Promise<Uint8Array>, lang: string): Promise<TextWriter> {
    const writer = new TextWriter(doc, load, lang);
    writer.fonts.set('base', await embed(doc, await load('base')));
    return writer;
  }

  get base(): PDFFont {
    return this.fonts.get('base')!.pdf;
  }

  /** Loads the fonts these texts need. Returns the characters that no font can draw. */
  async prepare(texts: Iterable<string>): Promise<string[]> {
    const unknown = new Set<string>();
    for (const text of texts) {
      const order = fontOrder(text, this.lang);
      for (const char of new Set(compose(plainText(text)))) {
        if (char === '\n' || DIRECTION_MARK.test(char) || SELECTOR.test(char)) continue;
        const code = char.codePointAt(0)!;
        let found = false;
        for (const id of order) {
          if (!this.fonts.has(id) && inRange(id, code)) {
            this.fonts.set(id, await embed(this.doc, id === 'marks' ? marksFont() : await this.load(id)));
          }
          if ((found = this.fonts.get(id)?.has(code) ?? false)) break;
        }
        if (!found) unknown.add(char);
      }
    }
    return [...unknown];
  }

  /**
   * The words of a text that cannot be laid out, or the whole line if it is none of them alone. There should not be any.
   * But if fontkit fails on one, it always will, so the person has to be told which one it is.
   */
  failing(text: string): string[] {
    const fails = (part: string): boolean => {
      try {
        this.layout(part, text);
        return false;
      } catch {
        return true;
      }
    };
    return [...new Set(text.split('\n').filter(fails).flatMap((line) => {
      const words = line.split(/\s+/).filter(fails);
      return words.length > 0 ? words : [line];
    }))];
  }

  /**
   * `context` is the whole text the line comes from; it settles the font for shared Chinese characters,
   * and whether a direction mark has something to do.
   */
  layout(source: string, context = source): Line {
    const order = fontOrder(context, this.lang);
    const line = compose(plainText(source, context));
    const key = `${order.join()} ${line}`;
    let result = this.lines.get(key);
    if (!result) this.lines.set(key, (result = this.layoutLine(line, order)));
    return result;
  }

  /**
   * Gives the letters of these lines their numbers in the fonts, in the order of the alphabet. It has to be told of all that
   * will be drawn, and before any of it is. In the order in which they are drawn the numbers would spell the first words.
   * Somebody may cover a name in this file some day, and its letters stay in the font for the other pages.
   */
  number(lines: Line[]): void {
    const used = new Map<LoadedFont, Map<Glyph, string>>();
    for (const { font, glyphs } of lines.flatMap(({ runs }) => runs)) {
      const own = used.get(font) ?? new Map<Glyph, string>();
      used.set(font, own);
      for (const glyph of glyphs) {
        if (!own.has(glyph)) own.set(glyph, `${textOf(glyph.codePoints)} ${JSON.stringify([glyph.parts, glyph.advanceWidth])}`);
      }
    }
    for (const [font, glyphs] of used) font.encode([...glyphs].sort(([, one], [, other]) => (one < other ? -1 : 1)).map(([glyph]) => glyph));
  }

  /** How far the letters of a line go above it and below, for a font size of 1. */
  reach({ runs }: Line): Reach {
    const reach = { above: 0, below: 0 };
    for (const { font, glyphs } of runs) {
      for (const glyph of new Set(glyphs)) {
        const [bottom, top] = font.edges(glyph).map((edge) => (edge * font.unit) / 1000) as [number, number];
        reach.above = Math.max(reach.above, top);
        reach.below = Math.max(reach.below, -bottom);
      }
    }
    return reach;
  }

  private layoutLine(line: string, order: DrawingFontId[]): Line {
    const { levels, paragraphs } = bidi.getEmbeddingLevels(line);
    const pieces: { font: LoadedFont; level: number; text: string }[] = [];
    let index = 0;
    for (const char of line) {
      const level = levels[index]!;
      index += char.length;
      if (DIRECTION_MARK.test(char)) continue;
      const last = pieces.at(-1);
      const font = this.fontFor(char, order, last?.font);
      const shown = level % 2 ? (bidi.getMirroredCharacter(char) ?? char) : char;
      if (last && last.font === font && last.level === level) last.text += shown;
      else pieces.push({ font, level, text: shown });
    }

    const seen = asSeen(pieces);
    const runs = seen.map(({ font, level, text }, index): Run => {
      const run = font.shape(text, level % 2 === 1);
      // A space is as wide as the base font has it. But some programs take a text for finished where the font changes, and
      // give the words of an Arabic name back in the order they are drawn. So a space between two words of one font goes
      // into that font. But not if one of them is the sign or the letter on a number that is in another font: with the
      // next word in one piece, it would be torn off its number.
      const [before, after] = [-1, 1].map((step) => {
        const [next, beyond] = [seen[index + step], seen[index + 2 * step]];
        return beyond && beyond.level > level && beyond.font !== next!.font ? undefined : next?.font;
      });
      if (!before || before !== after || before === font || !/^[ \u00a0]+$/.test(text)) return { font, ...run };
      const ratio = font.unit / before.unit;
      return {
        font: before,
        glyphs: run.glyphs.map(({ codePoints, advanceWidth }) => before.blank(textOf(codePoints), Math.round(advanceWidth * ratio))),
        places: run.places.map((place) => place * ratio),
        width: run.width * ratio,
      };
      // Where a joiner has no letter before it, there is nothing to draw, and nothing is needed of its font.
    }).filter(({ glyphs }) => glyphs.length > 0);
    const width = runs.reduce((sum, run) => sum + (run.width * run.font.unit) / 1000, 0);
    return { runs, width, rtl: (paragraphs[0]?.level ?? 0) % 2 === 1 };
  }

  private fontFor(char: string, order: DrawingFontId[], previous: LoadedFont | undefined): LoadedFont {
    const code = char.codePointAt(0)!;
    if (previous && (SELECTOR.test(char) || (previous.has(code) && ATTACHED.test(char)))) return previous;
    const has = (id: DrawingFontId) => this.fonts.get(id)?.has(code);
    // First as on the screen, where a font is only for its range, and then from any that has it.
    const id = order.find((id) => (id === 'base' || inRange(id, code)) && has(id)) ?? order.find(has) ?? 'base';
    return this.fonts.get(id)!;
  }

  /**
   * Shows a line at the current text position, between BT and ET.
   * `fontKey` returns the name of a font in the resources of the page or form.
   */
  show({ runs }: Line, size: number, fontKey: (font: PDFFont) => string): PDFOperator[] {
    return runs.flatMap(({ font, glyphs, places, width }) => {
      const codes = font.encode(glyphs);
      const parts: string[] = [];
      let hex = '';
      let pen = 0;
      const flush = () => {
        if (hex) parts.push(`<${hex}>`);
        hex = '';
      };
      const moveTo = (place: number) => {
        const shift = (place - pen) * font.unit;
        if (Math.abs(shift) <= 0.01) return;
        flush();
        parts.push(number(-shift));
        pen = place;
      };
      for (const [index, { advanceWidth }] of glyphs.entries()) {
        moveTo(places[index]!);
        hex += codes.slice(index * 4, index * 4 + 4);
        pen += advanceWidth;
      }
      moveTo(width);
      flush();
      return [op('Tf', fontKey(font.pdf), number(size)), op('TJ', `[${parts.join(' ')}]`)];
    });
  }
}

const number = (value: number) => String(Number(value.toFixed(3)));
const op = (name: string, ...args: string[]) => PDFOperator.of(name as Parameters<typeof PDFOperator.of>[0], args);
