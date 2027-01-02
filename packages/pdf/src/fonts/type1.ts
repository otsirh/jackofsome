import { isSpace } from '../content.ts';
import type { Box } from '../copy/geometry.ts';
import { around } from './around.ts';
import type { Letter } from './cff.ts';
import { MANY_STEPS, together } from './charstring.ts';
import { standardName } from './encodings.ts';

/** With these numbers the second part of a font is hidden, and every letter in it once more (Adobe Type 1 Font Format, chapter 7). */
const [OF_FILE, OF_LETTER] = [55665, 4330];

/** The commands that draw lines and curves. */
const LINES = new Set([5, 6, 7, 8, 30, 31]);

/** What a letter is made of. */
interface Drawn {
  width: number;
  box?: Box;
  /** The shared pieces that it calls. */
  pieces: Set<number>;
  /** The codes of two other letters that it is put together from, in the standard encoding, and where the second one goes. */
  parts?: { codes: [letter: number, accent: number]; dx: number; dy: number };
}

/**
 * A font with the curves of PostScript in their first form, which TeX and Ghostscript put into a PDF: a program in two parts, and
 * the second one is hidden. Letters and the pieces that they share keep the bytes that they have. What no letter needs is gone.
 */
export class Type1 {
  /** The name of each letter. The first one is what readers show for a letter that is not there. */
  readonly names: readonly string[];
  private readonly codes = new Map<number, string>();
  private readonly matrix: string;
  /** Hidden still, as they are in the file. */
  private readonly letters: readonly Uint8Array[];
  private readonly pieces: (Uint8Array | undefined)[] = [];
  /** What is ahead of the shared pieces, and what is between them and the letters. */
  private readonly before: Uint8Array;
  private readonly between: Uint8Array;
  /** How the program reads some bytes, and what comes behind them, each time. */
  private readonly words = { read: 'RD', piece: 'NP', letter: 'ND' };
  /** So many bytes ahead of each letter say nothing. */
  private lead = 4;

  constructor(bytes: Uint8Array) {
    const text = new TextDecoder('latin1').decode(bytes);
    const start = text.indexOf('eexec');
    if (start < 0) throw new Error('This font has no second part');
    const clear = text.slice(0, start);
    if (/\/(?:WeightVector|PaintType\s+[1-9])/.test(clear)) throw new Error('The letters of this font have no outlines of one kind');
    this.matrix = /\/FontMatrix\s*[[{]([^\]}]*)[\]}]/.exec(clear)?.[1]!.trim() ?? '0.001 0 0 0.001 0 0';
    const encoding = clear.slice(clear.indexOf('/Encoding'));
    if (/^\/Encoding\s+StandardEncoding/.test(encoding)) for (let code = 0; code < 256; code++) this.codes.set(code, standardName(code) ?? '.notdef');
    else for (const [, code, name] of encoding.matchAll(/\bdup\s+(\d+)\s*\/(\S+)\s+put\b/g)) this.codes.set(Number(code), name!);

    let from = start + 5;
    while (isSpace(bytes[from]!)) from++;
    if (/^[\da-f]{4}/i.test(String.fromCharCode(...bytes.subarray(from, from + 4)))) throw new Error('The second part of this font is written in digits');
    const hidden = opened(bytes.subarray(from), OF_FILE, 4);
    const words = new Words(hidden);
    const found = new Map<string, Uint8Array>();
    let [before, between]: (Uint8Array | undefined)[] = [];
    let behind = 0;
    for (let word = words.next(); found.size === 0; word = words.next()) {
      if (word === undefined) throw new Error('This font has no letters');
      if (word !== '/') continue;
      const at = words.at - 1;
      const key = words.next();
      if (key === 'lenIV') this.lead = words.number();
      else if (key === 'Subrs') {
        if (before) throw new Error('This font has its letters twice');
        before = hidden.subarray(0, at);
        words.number();
        words.next();
        for (behind = words.at; words.next() === 'dup'; behind = words.at) {
          const index = words.number();
          if (index > 65535) throw new Error('There is no such piece of a letter');
          this.pieces[index] = this.read(words, 'piece');
        }
        words.at = behind;
      } else if (key === 'CharStrings') {
        before ??= hidden.subarray(0, at);
        between = hidden.subarray(behind || at, at);
        for (let next = words.next(); next !== 'end' || found.size === 0; next = words.next()) {
          if (next === undefined) throw new Error('This font is cut off');
          if (next === '/') found.set(words.next() ?? '', this.read(words, 'letter'));
        }
      }
    }
    [this.before, this.between] = [before!, between!];
    const missing = found.get('.notdef');
    found.delete('.notdef');
    this.names = ['.notdef', ...found.keys()];
    this.letters = [missing ?? closed(Uint8Array.of(139, 139, 13, 14), OF_LETTER, this.lead), ...found.values()];
  }

  /** Some bytes, with how many there are ahead of them. */
  private read(words: Words, kind: 'piece' | 'letter'): Uint8Array {
    const length = words.number();
    this.words.read = words.next() ?? '';
    const bytes = words.bytes(length);
    const last = words.next() ?? '';
    this.words[kind] = last === 'noaccess' ? `${last} ${words.next()}` : last;
    return bytes;
  }

  get count(): number {
    return this.letters.length;
  }

  /** Which letter each code stands for by the font itself. */
  encoding(): Map<number, number> {
    return new Map(Array.from(this.codes, ([code, name]) => [code, this.names.indexOf(name)] as const).filter(([, id]) => id > 0));
  }

  /** Follows the commands that draw a letter, as pdf.js does. Throws if there is something in it that only a whole interpreter could follow. */
  private drawn(id: number): Drawn {
    const drawn: Drawn = { width: 0, pieces: new Set() };
    const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    let args: number[] = [];
    /** What a part of the font that is a program of its own gives back. */
    let given: number[] = [];
    let [x, y, steps] = [0, 0, 0];
    const go = (dx = 0, dy = 0) => {
      x += dx;
      y += dy;
      [box[0], box[1], box[2], box[3]] = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
    };
    const draws: Record<number, () => void> = {
      1: () => {}, 3: () => {}, 9: () => {}, 1200: () => {}, 1201: () => {}, 1202: () => {}, 1233: () => {},
      4: () => go(0, args[0]), 5: () => go(args[0], args[1]), 6: () => go(args[0]), 7: () => go(0, args[0]), 21: () => go(args[0], args[1]), 22: () => go(args[0]),
      8: () => [0, 2, 4].forEach((at) => go(args[at], args[at + 1])),
      30: () => [[0, args[0]], [args[1], args[2]], [args[3], 0]].forEach(([dx, dy]) => go(dx, dy)),
      31: () => [[args[0], 0], [args[1], args[2]], [0, args[3]]].forEach(([dx, dy]) => go(dx, dy)),
      13: () => [x, drawn.width] = [args[0]!, args[1]!],
      1207: () => [x, y, drawn.width] = [args[0]!, args[1]!, args[2]!],
    };
    /** Gives back whether the letter has ended. */
    const follow = (code: Uint8Array, depth: number): boolean => {
      for (let at = 0; at < code.length;) {
        if (++steps > MANY_STEPS || depth > 10) throw new Error('This letter has no end');
        const first = code[at++]!;
        if (first >= 32) {
          const [next = 0] = [code[at]];
          args.push(first < 247 ? first - 139 : first < 251 ? (first - 247) * 256 + next + 108 : first < 255 ? -(first - 251) * 256 - next - 108
            : (next << 24) | (code[at + 1]! << 16) | (code[at + 2]! << 8) | code[at + 3]!);
          at += first < 247 ? 0 : first < 255 ? 1 : 4;
          continue;
        }
        const command = first === 12 ? 1200 + code[at++]! : first;
        if (command === 11) return false;
        if (command === 14) return true;
        if (command === 10) {
          const index = args.pop() ?? -1;
          const piece = this.pieces[index];
          if (!piece) throw new Error('A piece of this letter is missing');
          drawn.pieces.add(index);
          if (follow(this.open(piece), depth + 1)) return true;
        } else if (command === 1206) {
          const [from, dx, dy, letter, accent] = args as [number, number, number, number, number];
          drawn.parts = { codes: [letter, accent], dx: x + dx - from, dy };
          return true;
        } else if (command === 1212) {
          const [over, under] = args.splice(-2) as [number, number];
          args.push(over / under);
        } else if (command === 1216) {
          const [count, which] = args.splice(-2) as [number, number];
          // Shallow curves, other hints from here on, and hints for letters with many strokes. Any other one may do whatever it likes.
          if (![0, 1, 2, 3, 12, 13].includes(which)) throw new Error('This letter does sums');
          given = count > 0 ? args.splice(-count) : [];
        } else if (command === 1217) {
          args.push(given.pop() ?? 0);
        } else {
          if (!draws[command]) throw new Error(`No letter has a command ${command}`);
          // A line or a curve begins where the last one ended.
          if (LINES.has(command)) go();
          draws[command]!();
          args = [];
        }
      }
      return false;
    };
    follow(this.open(this.letters[id]!), 0);
    if (box[0] !== Infinity) drawn.box = box;
    return drawn;
  }

  private open(letter: Uint8Array): Uint8Array {
    return this.lead < 0 ? letter : opened(letter, OF_LETTER, this.lead);
  }

  /** How large a letter is, with the two that it may be put together from. */
  private boxOf({ box, parts }: Drawn): Box | undefined {
    if (!parts) return box;
    const [letter, accent] = parts.codes.map((code) => this.drawn(this.numberOf(code)).box);
    return around([letter, accent && [accent[0] + parts.dx, accent[1] + parts.dy, accent[2] + parts.dx, accent[3] + parts.dy]]);
  }

  private numberOf(code: number): number {
    const id = this.names.indexOf(standardName(code) ?? '');
    if (id < 0) throw new Error('A part of this letter is not there');
    return id;
  }

  /** Whether there is nothing to see of a letter. */
  isEmpty(id: number): boolean {
    const { box, parts } = this.drawn(id);
    return !box && !parts;
  }

  /** How large all letters are together, in thousandths, and how large they are without the one for what is not there. */
  boxes(): Box[] {
    const own = this.letters.map((_, id) => this.boxOf(this.drawn(id)));
    return [own, own.slice(1)].map((boxes) => this.inThousandths(around(boxes)));
  }

  private inThousandths(box: Box): Box {
    return box.map((side) => side * 1000 * Number(this.matrix.split(/\s+/)[0])) as unknown as Box;
  }

  /**
   * A font with these letters and no others. A letter that is not there has nothing to see, unless `hasMissing`. `codes` are the
   * bytes that stand for them. The shared pieces have their numbers in the letters, so they keep them, and one that no letter
   * needs is empty.
   */
  with(letters: Letter[], { title, codes = [], hasMissing = false }: { title: string; codes?: number[]; hasMissing?: boolean }): { bytes: Uint8Array; box: Box; lengths: number[] } {
    const all = letters.map(({ id, name }) => ({ id, name }));
    const boxes: (Box | undefined)[] = hasMissing ? [this.boxOf(this.drawn(0))] : [];
    // The first four do the same in every font.
    const pieces = new Set([0, 1, 2, 3].filter((index) => this.pieces[index]));
    if (hasMissing) for (const piece of this.drawn(0).pieces) pieces.add(piece);
    // The list gets longer on the way.
    for (const { id } of all) {
      const drawn = this.drawn(id);
      boxes.push(this.boxOf(drawn));
      for (const piece of drawn.pieces) pieces.add(piece);
      // Readers look for the two that it is put together from by their names.
      for (const code of drawn.parts?.codes ?? []) {
        const name = standardName(code)!;
        if (!all.some((letter) => letter.name === name)) all.push({ id: this.numberOf(code), name });
      }
    }
    const box = around(boxes);

    const entry = (ahead: string, bytes: Uint8Array, kind: 'piece' | 'letter') => [latin(`${ahead} ${bytes.length} ${this.words.read} `), bytes, latin(` ${this.words[kind]}\n`)];
    const nothing = (...code: number[]) => (this.lead < 0 ? Uint8Array.from(code) : closed(Uint8Array.from(code), OF_LETTER, this.lead));
    const shared = Array.from({ length: Math.max(-1, ...pieces) + 1 }, (_, index) => entry(`dup ${index}`, pieces.has(index) ? this.pieces[index]! : nothing(11), 'piece'));
    const shapes = [{ name: '.notdef', bytes: hasMissing ? this.letters[0]! : nothing(139, 139, 13, 14) }, ...all.map(({ id, name }) => ({ name, bytes: this.letters[id]! }))];
    const safe = title.replace(/[^\w+.-]/g, '-');
    const sides = box.map((side, index) => (index < 2 ? Math.floor(side) : Math.ceil(side)));

    const clear = latin(`%!PS-AdobeFont-1.0: ${safe}
11 dict begin
/FontInfo 1 dict dup begin end readonly def
/FontName /${safe} def
/PaintType 0 def
/FontType 1 def
/FontMatrix [${this.matrix}] readonly def
/FontBBox {${sides.join(' ')}} readonly def
/Encoding 256 array
0 1 255 {1 index exch /.notdef put} for
${codes.map((code, index) => `dup ${code} /${all[index]!.name} put\n`).join('')}readonly def
currentdict end
currentfile eexec
`);
    const hidden = closed(together([
      this.before, ...(this.pieces.length > 0 ? [latin(`/Subrs ${shared.length} array\n`), ...shared.flat()] : []), this.between,
      latin(`/CharStrings ${shapes.length} dict dup begin\n`), ...shapes.flatMap(({ name, bytes }) => entry(`/${name}`, bytes, 'letter')),
      latin('end\nend\nreadonly put\nnoaccess put\ndup/FontName get exch definefont pop\nmark currentfile closefile\n'),
    ]), OF_FILE, 4);
    const last = latin(`${`${'0'.repeat(64)}\n`.repeat(8)}cleartomark\n`);
    return { bytes: together([clear, hidden, last]), box: this.inThousandths(box), lengths: [clear, hidden, last].map(({ length }) => length) };
  }
}

const latin = (text: string): Uint8Array => Uint8Array.from(text, (letter) => letter.charCodeAt(0));

function opened(bytes: Uint8Array, key: number, lead: number): Uint8Array {
  const clear = new Uint8Array(bytes.length);
  for (let at = 0; at < bytes.length; at++) {
    clear[at] = bytes[at]! ^ (key >> 8);
    key = ((bytes[at]! + key) * 52845 + 22719) & 0xffff;
  }
  return clear.subarray(lead);
}

/** The other way around, with so many zeros ahead. */
function closed(bytes: Uint8Array, key: number, lead: number): Uint8Array {
  const hidden = new Uint8Array(bytes.length + lead);
  hidden.set(bytes, lead);
  for (let at = 0; at < hidden.length; at++) {
    hidden[at]! ^= key >> 8;
    key = ((hidden[at]! + key) * 52845 + 22719) & 0xffff;
  }
  return hidden;
}

/** Signs that are a word by themselves. */
const SIGNS = '/[]{}()';

/** Reads a program word by word. */
class Words {
  at = 0;
  constructor(private readonly program: Uint8Array) {}

  next(): string | undefined {
    const { program } = this;
    while (this.at < program.length && (isSpace(program[this.at]!) || program[this.at] === 0x25)) {
      // A remark goes on to the end of its line.
      if (program[this.at] === 0x25) while (this.at < program.length && program[this.at] !== 10 && program[this.at] !== 13) this.at++;
      else this.at++;
    }
    if (this.at >= program.length) return undefined;
    let word = String.fromCharCode(program[this.at++]!);
    if (SIGNS.includes(word)) return word;
    for (let next = program[this.at]; next !== undefined && !isSpace(next) && !SIGNS.includes(String.fromCharCode(next)); next = program[++this.at]) word += String.fromCharCode(next);
    return word;
  }

  number(): number {
    const word = this.next() ?? '';
    if (!/^-?\d+$/.test(word)) throw new Error('There is something else in this font in place of a number');
    return Number(word);
  }

  /** So many bytes, which begin behind a single space. */
  bytes(length: number): Uint8Array {
    const from = this.at + 1;
    this.at = from + length;
    if (length < 0 || this.at > this.program.length) throw new Error('This font is cut off');
    return this.program.subarray(from, this.at);
  }
}
