import { inPage } from '@jackofsome/kit';
import { OPS } from './pdfjs.ts';

interface Dict {
  get: (name: string) => unknown;
}

/** What the worker of pdf.js reads fonts with. */
interface FontReader {
  xref: { root: Dict };
  options: { fontExtraProperties: boolean };
  translateFont: (given: { dict: Dict; toUnicode?: { name?: string } }) => Promise<Font>;
}

interface Font {
  /** The file does not hold it, or nothing that can be read. The browser then takes one of its own. */
  missingFile: boolean;
  /** Which characters its codes stand for, such as `90ms-RKSJ-H`. What the file does not say and pdf.js finds out is an object with that name. */
  cidEncoding: string | { name: string };
  isSerifFont: boolean;
  /** The names that a browser is to look for, as CSS has them. Without any of these it is `fallbackName`. */
  systemFontInfo: { css: string } | null;
  fallbackName: string;
  /** Which text each code stands for. */
  toUnicode?: { get: (code: number) => string | undefined };
}

/**
 * Many files in Japanese, Chinese and Korean do not hold their fonts, and the browser takes one of its own. Which one is right
 * depends on the language: 直 is written one way in Japan and another way in China. pdf.js does not ask for it. The file
 * mostly tells, and best of all with the font itself, which belongs to a collection of characters: those of Japan, of China, of
 * Taiwan or of Korea. Where the font says nothing, the file can have a language as a whole, and if that says nothing either, it
 * is probably the one that the site is read in. This is only a guess, and has a question mark.
 *
 * The page gets the language as the last of the names of the font: a browser sees one more there that it does not have. See
 * `mendLetters`. This runs in the worker, after pdf.js, and goes there as text, so it can use nothing from outside.
 */
export function tellLanguages({ prototype }: { prototype: FontReader }): void {
  const COLLECTIONS: [sign: RegExp, language: string][] = [
    [/Japan|JIS|RKSJ/, 'ja'], [/GB/, 'zh-CN'], [/CNS|B5/, 'zh-TW'], [/Korea|KR|KS/, 'ko'],
  ];
  let ofSite = '';
  self.addEventListener('message', ({ data }: MessageEvent<{ lang?: string }>) => {
    ofSite = data.lang ?? ofSite;
  });
  /** What is damaged or not there says nothing. The letters are drawn all the same. */
  const read = (value: () => unknown): string => {
    try {
      return String(value());
    } catch {
      return '';
    }
  };
  const { translateFont } = prototype;
  prototype.translateFont = async function (given) {
    const font = await translateFont.call(this, given);
    if (!font.missingFile) return font;
    const { cidEncoding } = font;
    const encoding = typeof cidEncoding === 'string' ? cidEncoding : cidEncoding.name;
    const isFor = `${read(() => (given.dict.get('CIDSystemInfo') as Dict).get('Ordering'))} ${encoding}`;
    let language = COLLECTIONS.find(([sign]) => sign.test(isFor))?.[1];
    // Letters that are all as wide as each other pdf.js takes for those of a typewriter. In such a font they always are, and a
    // contract in Mincho would come out in Gothic.
    const kind = !language ? 'monospace' : font.isSerifFont ? 'serif' : 'sans-serif';
    if (!language) {
      // It can have two bytes for each letter, with a mark in front. And some programs write `ja_JP`.
      const ofFile = read(() => this.xref.root.get('Lang')).replace(/[^\w-]/g, '').replace('_', '-');
      const guess = [ofFile, ofSite].find((one) => /^(ja|ko|zh)\b/i.test(one));
      if (!guess) return font;
      language = `${guess}?`;
    }
    const mend = (names: string) => `${names.replace(/monospace$/, kind)},"${language}"`;
    const info = font.systemFontInfo;
    // Another font of the file with the same name shares it.
    if (info) font.systemFontInfo = { ...info, css: mend(info.css) };
    else font.fallbackName = mend(font.fallbackName);
    return font;
  };
}

/**
 * Has pdf.js say of a letter that nobody knows what it stands for, where the file does not say it. By itself it takes the code
 * of the letter for its text. In the copy of a page the codes can be others, and it would be taken for another page.
 *
 * Only where a document is opened with `TOLD_APART`. This runs in the worker as well.
 */
export function tellUnknown({ prototype }: { prototype: FontReader }): void {
  const { translateFont } = prototype;
  prototype.translateFont = async function (given) {
    const font = await translateFont.call(this, given);
    const { toUnicode } = font;
    if (!this.options.fontExtraProperties || !toUnicode) return font;
    // Without any table every code stands for itself. But a file can also say by a name that it is so.
    const isGuess = 'firstChar' in toUnicode && given.toUnicode?.name === undefined;
    const get = toUnicode.get.bind(toUnicode);
    toUnicode.get = (code) => (isGuess ? undefined : get(code)) || '\ufffd';
    return font;
  };
}

/** What the worker reads the text of a page with, and of each drawing on it. */
interface TextReader {
  /** A drawing comes with the state that the page around it was in. */
  getTextContent: (given: { stateManager?: { state: { fontName: string | null } } | null }) => Promise<unknown>;
}

/**
 * Has pdf.js read the letters in a drawing by the fonts of the drawing. While it reads a text, it keeps a font for as long as
 * the name and the size stay the same. But a drawing has fonts of its own, and its `F1` is mostly another one than that of the
 * page around it. Its letters were read as others then: of a name there was "Contrac fso", and whoever looked for the name did
 * not find it. What is drawn was always right.
 *
 * This runs in the worker as well.
 */
export function lookUpFonts({ prototype }: { prototype: TextReader }): void {
  const { getTextContent } = prototype;
  prototype.getTextContent = function (given) {
    // Only the name is forgotten. A drawing that asks for no font is written in the one of the page.
    if (given.stateManager) given.stateManager.state.fontName = null;
    return getTextContent.call(this, given);
  };
}

/** What the worker takes two fonts for one by. */
interface FontChooser {
  /** `hash` is short for what the fonts are compared by, and empty if they are not compared. */
  preEvaluateFont: (font: Dict) => { dict: Dict; composite: boolean; hash: string };
}

/**
 * Has pdf.js tell two fonts apart that differ only in how wide their letters are if nothing else is said, or in where they
 * stand in a line that goes down. What a file says of a font as a whole, several fonts can share. pdf.js takes those for one if
 * they are the same in what it compares, and it does not compare any of that. The letters of the one then stood where those of
 * the other belong.
 *
 * This runs in the worker as well.
 */
export function tellFontsApart({ prototype }: { prototype: FontChooser }): void {
  const { preEvaluateFont } = prototype;
  const say = (value: unknown): string => (Array.isArray(value) ? `[${value.map(say)}]` : String(value));
  prototype.preEvaluateFont = function (font) {
    const found = preEvaluateFont.call(this, font);
    if (found.hash && found.composite) found.hash += say(['DW', 'DW2', 'W2'].map((key) => found.dict.get(key)));
    return found;
  };
}

/** What draws in pdf.js, as far as it is about letters. */
export interface Writer {
  ctx: CanvasRenderingContext2D;
  /** What it does in a step, by the number that this kind of step has. */
  [kind: number]: (step: number, glyphs: ({ unicode: string } | number)[]) => void;
}

/** The language behind the names of a font. A browser can leave out the quotation marks. */
const LANGUAGE = /, ?"?((?:ja|ko|zh)\b[\w-]*)(\?)?"?$/i;
export const withoutLanguage = (names: string) => names.replace(LANGUAGE, '');
/** What only these languages are written with, together with the signs that they share, such as 、 and 「. */
const THEIRS = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}]/u;

/**
 * Has pdf.js draw every text in the language that `tellLanguages` has found for its font. By itself it draws in none, and a
 * browser then mostly takes Chinese letters. A guess holds only for a text that is written like that: anything else would
 * come from a Japanese font as well, with letters as wide as 直.
 *
 * pdf.js keeps all of these names to itself. If a new version changes them, `letters.test.ts` says so.
 */
export function mendLetters<W extends Writer>(writer: W): W {
  const showText = writer[OPS.showText]!;
  writer[OPS.showText as number] = (step, glyphs) => {
    const { ctx } = writer;
    const [, language, isGuess] = LANGUAGE.exec(ctx.font) ?? [];
    const isTheirs = !isGuess || glyphs.some((glyph) => typeof glyph === 'object' && THEIRS.test(glyph.unicode));
    if ('lang' in ctx) ctx.lang = (isTheirs && language) || 'inherit';
    else if (language) findFont(ctx, isTheirs ? language : '');
    showText.call(writer, step, glyphs);
    // It is only for this text. If the state of the canvas is saved with a language in it, Chromium forgets that there is one, but
    // draws on in it, and does not hear any more that it should not.
    if ('lang' in ctx) ctx.lang = 'inherit';
  };
  return writer;
}

/**
 * Has an older browser look for the font of a canvas once more, and in this language. There, only a canvas that is in the page
 * has a language, and only at the moment when it is told its font.
 */
function findFont(ctx: CanvasRenderingContext2D, language: string): void {
  const { canvas, font } = ctx;
  canvas.lang = language;
  inPage(canvas, () => {
    // It would not look again for the one that it has.
    ctx.font = '1px serif';
    ctx.font = font;
  });
}
