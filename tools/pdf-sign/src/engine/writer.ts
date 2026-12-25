import { PDFOperator, type PDFDocument, type PDFFont } from '@cantoo/pdf-lib';
import fontkit from '@cantoo/fontkit';
import bidiFactory from 'bidi-js';
import { DIRECTION_MARK, plainText } from './characters.ts';
import { marksFont } from './marks.ts';
import { compose, fontOrder, inRange, type DrawingFontId, type FontId } from './scripts.ts';

/*
 * pdf-lib writes a string as a plain row of glyphs in one font. That is not
 * enough for Arabic and Hindi, where glyphs are moved around each other, for
 * lines that mix directions, or for text that needs several fonts. So lines
 * are laid out here and written with exact positions.
 */

interface Glyph { id: number; codePoints: number[]; advanceWidth: number }
interface Subset { glyphs: number[]; includeGlyph(glyph: number | Glyph): number }
interface ShapedRun { glyphs: Glyph[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] }
interface FontkitFont {
  unitsPerEm: number;
  hasGlyphForCodePoint(code: number): boolean;
  layout(text: string, features?: unknown, script?: unknown, language?: unknown, direction?: 'ltr' | 'rtl'): ShapedRun;
  getGlyph(id: number, codePoints?: number[]): Glyph;
  createSubset(): Subset;
}

/** Everything that identifies the font inside the PDF, plus what is needed to lay text out with it. */
interface LoadedFont {
  pdf: PDFFont;
  has(code: number): boolean;
  shape(text: string, rtl: boolean): ShapedRun;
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

const bidi = bidiFactory();

/** It picks one of the forms that a font has for the character before it. By itself it is in no font. */
const SELECTOR = /\p{VS}/u;

async function embed(doc: PDFDocument, bytes: Uint8Array): Promise<LoadedFont> {
  const font = (fontkit as unknown as { create(data: Uint8Array): FontkitFont }).create(bytes);
  const layout = font.layout.bind(font);
  const getGlyph = font.getGlyph.bind(font);
  // pdf-lib asks the font to lay out each string it encodes. Handing it glyphs
  // that are already laid out leaves it the parts it is good at: the subset,
  // the widths and the map back to Unicode.
  let next: Glyph[] = [];
  font.layout = () => ({ glyphs: next, positions: [] });

  // That map has one text per glyph, but one shape can stand for several letters:
  // many Arabic ones differ only in dots, which are glyphs of their own. So each
  // pair of shape and text goes in as a separate glyph, with an id made up here.
  const shapes: number[] = [];
  const variants = new Map<string, Glyph>();
  const createSubset = font.createSubset.bind(font);
  font.createSubset = () => {
    const subset = createSubset();
    const include = subset.includeGlyph.bind(subset);
    const included = new Map<number, number>();
    subset.includeGlyph = (glyph) => {
      if (typeof glyph === 'number') return include(glyph);
      let code = included.get(glyph.id);
      if (code === undefined) included.set(glyph.id, (code = subset.glyphs.push(shapes[glyph.id]!) - 1));
      return code;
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
      font.getGlyph = (id, codePoints = []) => Object.create(getGlyph(id), { codePoints: { value: codePoints } }) as Glyph;
      const run = layout(text, undefined, undefined, undefined, rtl ? 'rtl' : 'ltr');
      font.getGlyph = getGlyph;
      const texts = rtl ? run.glyphs.map((glyph) => glyph.codePoints) : readingOrder(text, run.glyphs);
      const glyphs = run.glyphs.map(({ id, advanceWidth }, index) => {
        const key = `${id} ${texts[index]!.join()}`;
        let glyph = variants.get(key);
        if (!glyph) variants.set(key, (glyph = { id: shapes.push(id) - 1, codePoints: texts[index]!, advanceWidth }));
        return glyph;
      });
      return { glyphs, positions: run.positions };
    },
    encode(glyphs) {
      next = glyphs;
      return pdf.encodeText('').asString();
    },
    unit: 1000 / font.unitsPerEm,
  };
}

/**
 * In Hindi some signs are drawn before the letter they follow. For text to be
 * found and copied as written, the glyphs of such a group share out its
 * characters in the order they are written.
 */
function readingOrder(text: string, glyphs: Glyph[]): number[][] {
  const written = Array.from(text, (char) => char.codePointAt(0)!);
  const result: number[][] = [];
  let group: number[] = [];
  let size = 0;
  for (const [index, glyph] of glyphs.entries()) {
    group.push(...glyph.codePoints);
    size++;
    const part = written.slice(0, group.length);
    const last = index === glyphs.length - 1;
    if (!last && (group.length === 0 || [...part].sort().join() !== [...group].sort().join())) continue;
    written.splice(0, part.length);
    if (last) part.push(...written);
    for (; size > 1; size--) result.push(part.splice(0, 1));
    result.push(part);
    group = [];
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

    // Put the pieces in the order they are seen: rule L2 of the Unicode bidi algorithm.
    for (let level = Math.max(0, ...pieces.map((piece) => piece.level)); level > 0; level--) {
      for (let start = 0; start < pieces.length; start++) {
        let end = start;
        while (end < pieces.length && pieces[end]!.level >= level) end++;
        if (end > start) pieces.splice(start, end - start, ...pieces.slice(start, end).reverse());
        start = end;
      }
    }

    const runs = pieces.map(({ font, level, text }) => ({ font, ...font.shape(text, level % 2 === 1) }));
    const width = runs.reduce(
      (sum, { font, positions }) => positions.reduce((total, position) => total + (position.xAdvance * font.unit) / 1000, sum),
      0,
    );
    return { runs, width, rtl: (paragraphs[0]?.level ?? 0) % 2 === 1 };
  }

  private fontFor(char: string, order: DrawingFontId[], previous: LoadedFont | undefined): LoadedFont {
    const code = char.codePointAt(0)!;
    // Accents and joiners belong to the letter before them.
    if (previous && (SELECTOR.test(char) || (previous.has(code) && /[\p{M}\u200c\u200d]/u.test(char)))) return previous;
    for (const id of order) {
      const font = this.fonts.get(id);
      if (font?.has(code)) return font;
    }
    return this.fonts.get('base')!;
  }

  /**
   * Shows a line at the current text position, between BT and ET.
   * `fontKey` returns the name of a font in the resources of the page or form.
   */
  show({ runs }: Line, size: number, fontKey: (font: PDFFont) => string): PDFOperator[] {
    const operators: PDFOperator[] = [];
    for (const { font, glyphs, positions } of runs) {
      const codes = font.encode(glyphs);
      const parts: string[] = [];
      let hex = '';
      let shift = 0;
      let rise = 0;
      const flush = () => {
        if (hex) parts.push(`<${hex}>`);
        hex = '';
      };
      const move = () => {
        flush();
        if (Math.abs(shift) > 0.01) parts.push(number(-shift));
        shift = 0;
      };
      const write = () => {
        move();
        if (parts.length > 0) operators.push(op('TJ', `[${parts.splice(0).join(' ')}]`));
      };

      operators.push(op('Tf', fontKey(font.pdf), number(size)));
      for (const [index, glyph] of glyphs.entries()) {
        const { xAdvance, xOffset, yOffset } = positions[index]!;
        if (yOffset !== rise) {
          write();
          rise = yOffset;
          operators.push(op('Ts', number((rise * font.unit * size) / 1000)));
        }
        shift += xOffset * font.unit;
        if (Math.abs(shift) > 0.01) move();
        hex += codes.slice(index * 4, index * 4 + 4);
        shift += (xAdvance - xOffset - glyph.advanceWidth) * font.unit;
      }
      write();
      if (rise !== 0) operators.push(op('Ts', '0'));
    }
    return operators;
  }
}

const number = (value: number) => String(Number(value.toFixed(3)));
const op = (name: string, ...args: string[]) => PDFOperator.of(name as Parameters<typeof PDFOperator.of>[0], args);
