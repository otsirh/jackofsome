import { PDFDict, PDFName, type PDFContext } from '@cantoo/pdf-lib';
import { asText } from '../bytes.ts';
import { unpacked } from '../content.ts';
import type { Box } from '../copy/geometry.ts';
import { isOnlyRoom } from '../unnamed.ts';

const name = PDFName.of;
/** How the drawing of a letter begins that says how large it is: how far it is to the next one, and then the box around it. */
const SIZE = /^\s*(?:[-+.\d]+\s+){2}([-+.\d]+)\s+([-+.\d]+)\s+([-+.\d]+)\s+([-+.\d]+)\s+d1\s/;

/** A font whose letters are small drawings, made with the same commands as a page. Each of them has a name. */
export class Type3 {
  readonly names: string[];
  private readonly letters: PDFDict;

  constructor(private readonly font: PDFDict) {
    const [letters, own] = ['CharProcs', 'Resources'].map((key) => font.lookup(name(key)));
    if (!(letters instanceof PDFDict)) throw new Error('This font has no drawings of its letters');
    // Which letters of another font it takes for them would have to be known by each of its own.
    if (own instanceof PDFDict && own.has(name('Font'))) throw new Error('There are texts in the letters of this font');
    this.letters = letters;
    this.names = letters.keys().map((key) => key.decodeText());
  }

  /** Whether there is nothing to see of a letter. */
  isEmpty(id: number): boolean {
    return isOnlyRoom(this.start(id));
  }

  /** Only the document says which letter a code stands for. */
  encoding(): Map<number, number> {
    return new Map();
  }

  /**
   * What the font says of how its letters look, with only these of them, each under its new name. What else there is to draw with
   * in its resources stays behind when the page is copied.
   */
  with(letters: { id: number; name: string }[], context: PDFContext): PDFDict {
    const made = context.obj({
      Subtype: 'Type3', FontBBox: this.around(letters),
      CharProcs: Object.fromEntries(letters.map((letter) => [letter.name, this.letters.get(name(this.names[letter.id]!))!])),
    });
    for (const key of ['FontMatrix', 'Resources'].map(name)) if (this.font.has(key)) made.set(key, this.font.get(key)!);
    return made;
  }

  /** The first commands of the drawing of a letter. */
  private start(id: number): string {
    return asText(unpacked(this.letters.lookup(name(this.names[id]!))).subarray(0, 200));
  }

  /** The box around these letters. If one does not say how large it is, there is none, and readers know that from a box without any size. */
  private around(letters: { id: number }[]): Box {
    let [left, bottom, right, top] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { id } of letters) {
      const size = SIZE.exec(this.start(id));
      if (!size) return [0, 0, 0, 0];
      const [x, y, toX, toY] = size.slice(1).map(Number) as unknown as Box;
      [left, bottom, right, top] = [Math.min(left, x, toX), Math.min(bottom, y, toY), Math.max(right, x, toX), Math.max(top, y, toY)];
    }
    return letters.length > 0 && Number.isFinite(left + bottom + right + top) ? [left, bottom, right, top] : [0, 0, 0, 0];
  }
}
