import { OPS, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { lacksRoom } from './blame.ts';
import { Digest } from './digest.ts';
import { withoutLanguage } from './letters.ts';
import { tellValues, type Note } from './lying.ts';

/** What pdf.js would draw something with: commands, and what each of them is given. */
export interface Commands {
  fnArray: number[];
  argsArray: (unknown[] | null)[];
}

/** A font as pdf.js gives it, with what counts for how its letters look. Its own types do not say this. */
interface Font {
  loadedName: string;
  isType3Font: boolean;
  /** How each letter is drawn, if that is said in commands as for a page. */
  charProcOperatorList?: ReadonlyMap<string, Commands>;
  /** What to take in place of a font that is not in the file. */
  systemFontInfo: { baseFontName: string; src: string; style: object } | null;
  fallbackName: string;
  missingFile: boolean;
  isInvalidPDFjsFont: boolean;
  fontMatrix: number[] | undefined;
  black: boolean;
  bold: boolean;
  italic: boolean;
  remeasure: boolean;
  vertical: boolean;
}

interface Glyph {
  fontChar: string;
  unicode: string;
  width: number;
  accent: { fontChar: string; offset: object } | null;
  vmetric?: number[];
  operatorListId?: string;
  isSpace: boolean;
  isInFont: boolean;
  isRotated: boolean;
}

/** What pdf.js tells of a note besides, and what counts beside its look. */
interface Said extends Note {
  rect: number[];
  contentsObj?: { str: string };
  unsafeUrl?: string;
}

/**
 * What a document has to be opened with for `shownIn`: so that pdf.js tells the lines of each letter and the dots of each
 * picture. Otherwise it leaves photos to the browser, and of what that makes of them nothing can be said. The last one has the
 * worker say which letters nobody knows, see `tellUnknown`.
 */
export const TOLD_APART = {
  disableFontFace: true, useSystemFonts: true, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, fontExtraProperties: true,
};

/**
 * Tells of the pages of a document, one after the other, what they show. It is said in short, and two pages of which the
 * same is said look the same. This goes by the commands that pdf.js draws a page with, and draws nothing: some browsers
 * falsify what is read back from a canvas. A letter counts with its lines and with what it stands for, a picture with its
 * dots, what is on a layer with whether that is to be seen, and a note also with what it says. Null for a page that
 * pdf.js cannot read, or not all of it. `look` is for whoever wants to see the commands of each page as well.
 */
export async function shownIn(doc: PDFDocumentProxy, look?: Look): Promise<(index: number) => Promise<string | null>> {
  const layers = await doc.getOptionalContentConfig();
  const names: Names = { known: new Map(), letters: new Map() };
  let asked = 0;
  return async (index) => {
    let page: PDFPageProxy | undefined;
    try {
      // If a page is in the file twice, pdf.js finds the second place only after it was asked for the first one. When the file
      // was opened, it was asked for all of them, one after the other.
      while (asked < index) await doc.getPage(++asked).catch(() => null);
      const read = await doc.getPage(index + 1).then(async (own) => {
        page = own;
        // Where pdf.js cannot read what lies on the page, it stops halfway, and says so only here. One after the other: see `lyingOn`.
        const notes: Said[] = await own.getAnnotations();
        return { page: own, notes, commands: (await own.getOperatorList({ annotationMode: tellValues(own, notes) })) as Commands };
      }).catch((error: unknown) => {
        if (lacksRoom(error)) throw error;
      });
      if (read) await look?.(index, read.page, read.commands);
      return read ? await new Drawing(read.page, layers, names).digest(read.commands, read.notes) : null;
    } finally {
      page?.cleanup();
    }
  };
}

/** Is given each page (zero-based) with all the commands that it is drawn with. */
export type Look = (index: number, page: PDFPageProxy, commands: Commands) => Promise<void>;

/** What stands behind the names that pdf.js gives to fonts, pictures and patterns. In another file it gives them other ones. */
interface Names {
  known: Map<string, Digest>;
  /** The letters of a font, each by how it looks. */
  letters: Map<string, Map<string, Digest>>;
}

/** What the next letters are drawn with: their font, and whether their words are set further apart. */
interface State {
  font: string;
  isSpaced: boolean;
}
const START: State = { font: '', isSpaced: false };

/** Takes in the commands of one page. */
class Drawing {
  private now = START;
  /** What the page comes back to. */
  private readonly saved: State[] = [];

  constructor(
    private readonly page: PDFPageProxy,
    private readonly layers: { isVisible(layer: unknown): boolean },
    private readonly names: Names,
  ) {}

  async digest(commands: Commands, notes: Said[]): Promise<string> {
    const { fnArray, argsArray } = commands;
    // A picture may still be on its way. pdf.js says beforehand which ones, but it does not name the patterns there, which come first.
    for (const [index, command] of fnArray.entries()) {
      if (command === OPS.dependency) await Promise.all((argsArray[index] as string[]).map((name) => new Promise<unknown>((resolve) => this.objects(name).get(name, resolve))));
    }
    // What lies on the page comes after what is written on it, one note after the other, each perhaps on a layer of its own.
    const starts = fnArray.flatMap((command, index) => (command !== OPS.beginAnnotation ? [] : fnArray[index - 1] === OPS.beginMarkedContentProps ? index - 1 : index));
    const looks = starts.map((start, index) => ({
      rect: (argsArray[start]![0] === 'OC' ? argsArray[start + 1] : argsArray[start])![1] as Rect,
      digest: this.part({ fnArray: fnArray.slice(start, starts[index + 1]), argsArray: argsArray.slice(start, starts[index + 1]) }),
    }));
    const texts = notes.flatMap(({ rect, contentsObj, fieldType, fieldValue, unsafeUrl }) => {
      // Which button of several is chosen can be seen. If it is on a page that is not in the copy, it is not named there either.
      const said = [contentsObj?.str, fieldType === 'Btn' ? null : fieldValue, unsafeUrl].map((one) => one || null);
      return said.some(Boolean) ? this.part([rect, said]) : [];
    });
    const { width, height, transform } = this.page.getViewport({ scale: 1 });
    const own = { fnArray: fnArray.slice(0, starts[0]), argsArray: argsArray.slice(0, starts[0]) };
    return this.part([width, height, transform, own, inAnyOrder(looks), texts.sort()]);
  }

  private part(value: unknown): string {
    const digest = new Digest();
    this.now = START;
    this.take(value, digest);
    return `${digest}`;
  }

  /** Where what this stands for is to be found. */
  private objects(name: string): PDFPageProxy['objs'] {
    return name.startsWith('g_') ? this.page.commonObjs : this.page.objs;
  }

  /** What this stands for, if it is one of the names. */
  private named(name: string): Digest | undefined {
    const known = this.names.known.get(name);
    if (known || !this.objects(name).has(name)) return known;
    const object: unknown = this.objects(name).get(name);
    const digest = new Digest();
    // Of a font that cannot be used there is only the reason, in words. No letter is drawn with it then.
    this.take(isFont(object) ? whatCounts(object) : typeof object === 'string' ? null : object, digest);
    this.names.known.set(name, digest);
    return digest;
  }

  private command(command: number, args: unknown[], digest: Digest): void {
    // All that this names comes up again where it is drawn.
    if (command === OPS.dependency) return;
    digest.word(command);
    if (command === OPS.showText) return this.text(args[0] as (Glyph | number)[], digest);
    // After a drawing the page goes on with what was set before it.
    if (command === OPS.save || command === OPS.paintFormXObjectBegin) this.saved.push(this.now);
    else if (command === OPS.restore || command === OPS.paintFormXObjectEnd) this.now = this.saved.pop() ?? START;
    else if (command === OPS.setFont) this.now = { ...this.now, font: args[0] as string };
    else if (command === OPS.setWordSpacing) this.now = { ...this.now, isSpaced: args[0] !== 0 };
    else if (command === OPS.setGState) {
      for (const [entry, value] of args[0] as [string, unknown][]) if (entry === 'Font') this.now = { ...this.now, font: (value as [string])[0] };
    }
    // Of all that may be said about a part of a page only its layer counts, and only whether that is to be seen.
    if (command === OPS.beginMarkedContentProps) this.take(args[0] === 'OC' && this.layers.isVisible(args[1]), digest);
    // The name of a note comes first, and is the number of an object. Last is whether it has a canvas of its own, which no tool gives it.
    else this.take(command === OPS.beginAnnotation ? args.slice(1, 4) : args, digest);
  }

  private text(glyphs: (Glyph | number)[], digest: Digest): void {
    const { font, isSpaced } = this.now;
    let letters = this.names.letters.get(font);
    if (!letters) this.names.letters.set(font, (letters = new Map()));
    digest.word(glyphs.length);
    for (const glyph of glyphs) {
      if (typeof glyph === 'number') {
        digest.number(glyph);
        continue;
      }
      const { unicode, width, accent, vmetric } = glyph;
      digest.text(unicode);
      digest.number(width);
      // What makes it a space is its code. That counts only where words are set further apart: any other letter can look like one.
      digest.word(Number(glyph.isSpace && isSpaced) + 4 * Number(glyph.isRotated));
      digest.digest(this.letter(glyph.operatorListId ?? glyph.fontChar, letters, glyph.isInFont));
      if (vmetric) this.take(vmetric, digest);
      if (accent) {
        this.take(accent.offset, digest);
        digest.digest(this.letter(accent.fontChar, letters));
      }
    }
  }

  /** How a letter of the font looks. */
  private letter(letter: string, letters: Map<string, Digest>, isInFont = true): Digest {
    const key = `${Number(isInFont)}${letter}`;
    const found = letters.get(key);
    if (found) return found;
    const { commonObjs } = this.page;
    const { font: name } = this.now;
    const [font, lines] = [name, `${name}_path_${letter}`].map((name) => (commonObjs.has(name) ? commonObjs.get(name) : undefined));
    const digest = new Digest();
    if (isFont(font) && font.isType3Font) {
      const commands = font.charProcOperatorList?.get(letter);
      if (commands) this.run(commands, digest);
    } else if (!isFont(font) || font.missingFile) {
      // The font is not in the file, and what counts of it was taken in where it was set.
      digest.word(Number(isInFont));
      digest.text(letter);
    } else if (isInFont && lines && !isBlank(lines.path)) {
      // Anything else there is not to be seen: a space, or a letter that the font in the file lacks.
      this.take(lines.path, digest);
    }
    letters.set(key, digest);
    return digest;
  }

  /** Takes in commands that come in the middle of others. After them it goes on with what was set before. */
  private run({ fnArray, argsArray }: Commands, digest: Digest): void {
    const { now } = this;
    for (let index = 0; index < fnArray.length; index++) this.command(fnArray[index]!, argsArray[index] ?? [], digest);
    this.now = now;
  }

  /** Takes in anything, with all that is in it. */
  private take(value: unknown, digest: Digest): void {
    if (typeof value === 'number') digest.number(value);
    else if (typeof value === 'string') {
      const named = this.named(value);
      if (named) digest.digest(named);
      else digest.text(value);
    } else if (typeof value !== 'object' || value === null) digest.text(String(value));
    else if (value instanceof Uint8Array || value instanceof Uint8ClampedArray) digest.bytes(value);
    else if (Array.isArray(value) || ArrayBuffer.isView(value)) {
      const list = value as unknown as ArrayLike<unknown>;
      digest.word(list.length);
      for (let index = 0; index < list.length; index++) this.take(list[index], digest);
    } else if ('fnArray' in value) {
      // A pattern in the middle of a page begins with nothing set, as the page does.
      const { now } = this;
      this.now = START;
      this.run(value as Commands, digest);
      this.now = now;
    } else {
      // Something of the browser itself, such as a picture that it has unpacked, would come to the same whatever is in it.
      if (Object.getPrototypeOf(value) !== Object.prototype) throw new Error(`There is no telling what this ${value.constructor?.name} shows`);
      for (const [entry, part] of Object.entries(value)) {
        // The number of the object that a picture comes from.
        if (entry === 'ref') continue;
        digest.text(entry);
        this.take(part, digest);
      }
    }
  }
}

type Rect = [left: number, bottom: number, right: number, top: number];

/**
 * pdf.js draws fields after everything else that lies on a page. A signature stays in a copy as a stamp, and is then drawn
 * before them. That makes a difference only where one lies on the other, so each note is told by itself and by those below it.
 */
function inAnyOrder(looks: { rect: Rect; digest: string }[]): string[] {
  return looks.map(({ rect: [left, bottom, right, top], digest }, index) => {
    const below: string[] = [];
    for (let at = 0; at < index; at++) {
      const other = looks[at]!;
      if (other.rect[0] < right && left < other.rect[2] && other.rect[1] < top && bottom < other.rect[3]) below.push(other.digest);
    }
    return [digest, ...below.sort()].join();
  }).sort();
}

/** Lines that go nowhere. Some of them are closed all the same. */
const isBlank = (path: ArrayLike<number>) => Array.prototype.every.call(path, (step) => step === CLOSE);
/** How pdf.js says in the lines of a letter that they go back to where they began. It does not tell others the name of it. */
const CLOSE = 4;

const isFont = (object: unknown): object is Font => typeof object === 'object' && object !== null && 'loadedName' in object;

/**
 * All of a font that has to do with how it looks, but for the lines of its letters. What to take in its place counts only if it
 * is not in the file. The language of the letters is the same in a
 * new file, unless it was guessed from what the old one says of itself as a whole. Of that the new one may say less, and it is no
 * reason to make a picture of a page.
 */
const whatCounts = ({ systemFontInfo, fallbackName, missingFile, isInvalidPDFjsFont, isType3Font, fontMatrix, black, bold, italic, remeasure, vertical }: Font) => [
  systemFontInfo && [systemFontInfo.baseFontName, systemFontInfo.src, systemFontInfo.style],
  missingFile && withoutLanguage(fallbackName), missingFile, isInvalidPDFjsFont, isType3Font, fontMatrix, black, bold, italic, remeasure, vertical,
];
