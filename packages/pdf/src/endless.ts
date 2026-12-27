/** What pdf.js reads a picture with, and a stencil, which has no colours of its own. */
interface Pictures {
  prototype: Picture;
  createMask(given: { image: { dict: Entries } }): unknown;
}
interface Picture {
  /** How many bits each value has. */
  bpc: number;
  /** How large it is, or what is see-through in it, whichever is larger. */
  drawWidth: number;
  drawHeight: number;
  createImageData(...how: unknown[]): unknown;
  getComponents(bytes: Uint8Array): unknown;
}

interface Entries {
  /** What stands there under the first of these names. */
  get(...keys: string[]): unknown;
  getArray(key: string): unknown;
  set(key: string, value: unknown): void;
}

/** What it reads a mesh with, whose corners have colours that run into one another. */
interface Mesh {
  context: { bitsPerCoordinate: number };
  readBits(count: number): number;
  readCoordinate(): number[];
}

/** What it reads the values with that a colour is reckoned from. `sizes`: how many there are in each direction. */
interface Values {
  getSampleArray(sizes: number[], outputs: number, bits: number, stream: { getBytes(): Uint8Array }): number[];
}

/** What it reads the widths of the characters of a font with, and their heights. */
interface Widths {
  extractWidths(dict: Entries, ...more: unknown[]): unknown;
}

/** What it unpacks something with that is kept in rows, each as what is different from the one before. */
interface Rows {
  columns: number;
  colors: number;
  bits: number;
  readBlockTiff(): void;
  readBlockPng(): void;
}

/**
 * Runs in the worker, behind pdf.js. It goes there as text, so it can use nothing from outside.
 *
 * pdf.js takes the word of a file for how many there are of something: how many dots a picture has, how many bits each value of
 * it, or up to which character a width holds. In a damaged file this may be two billion. Then pdf.js never comes to an end, or
 * fills the memory. No page is drawn any more, the others neither, and nobody is told. So it is made to refuse what no file can
 * mean. It leaves that out, as it does with a picture that it cannot read, draws the rest, and the page says that something is
 * missing.
 *
 * None of this goes by how long something takes, or by how much memory there is. A sound scan may be very large, and a phone slow.
 */
function refuseEndless(
  pictures: Pictures, { prototype: mesh }: { prototype: Mesh }, values: Values,
  { prototype: widths }: { prototype: Widths }, { prototype: rows }: { prototype: Rows },
): void {
  /** It counts in 32 bits. Of a longer value it keeps only the end, and that says nothing. */
  const MOST_BITS = 32;
  /** Half as many are enough for a page of 200 inches in the finest print, and most programs take no larger one. */
  const LONGEST_SIDE = 1e6;
  const refuse = (what: string): never => {
    throw new Error(`No file can mean ${what}`);
  };
  const measure = (width: unknown, height: unknown) => {
    if (Number(width) > LONGEST_SIDE || Number(height) > LONGEST_SIDE) refuse(`a picture of ${width} by ${height} dots`);
  };

  const { createMask, prototype: picture } = pictures;
  pictures.createMask = function (given) {
    const { dict } = given.image;
    measure(dict.get('W', 'Width'), dict.get('H', 'Height'));
    return createMask.call(this, given);
  };
  const { createImageData, getComponents } = picture;
  picture.createImageData = function (...how) {
    measure(this.drawWidth, this.drawHeight);
    return createImageData.apply(this, how);
  };
  picture.getComponents = function (bytes) {
    if (this.bpc > MOST_BITS) refuse(`${this.bpc} bits for a value`);
    return getComponents.call(this, bytes);
  };

  // With something else than a number it reads nothing, and never sees that it has gone through all there is.
  const { readBits, readCoordinate } = mesh;
  mesh.readBits = function (count) {
    if (!(count >= 0 && count <= MOST_BITS)) refuse(`${count} bits for a value`);
    return readBits.call(this, count);
  };
  mesh.readCoordinate = function () {
    if (!(this.context.bitsPerCoordinate > 0)) refuse('a place of no bits');
    return readCoordinate.call(this);
  };

  const { getSampleArray } = values;
  values.getSampleArray = function (sizes, outputs, bits, stream) {
    const bytes = stream.getBytes();
    const count = sizes.reduce((product, size) => product * size, outputs);
    // It takes those for nothing that are not in the file. Some programs forget the last ones, but not a million.
    if (bits > MOST_BITS || count > bytes.length * 8 + 1e6) refuse(`${count} values of ${bits} bits in ${bytes.length} bytes`);
    return getSampleArray.call(this, sizes, outputs, bits, { getBytes: () => bytes });
  };

  const { extractWidths } = widths;
  widths.extractWidths = function (dict, ...more) {
    /** No character of a font has a higher number (ISO 32000-2, Annex C), and no width is as large. */
    const LAST = 0xffff;
    for (const key of ['W', 'W2']) {
      const said = dict.getArray(key);
      if (Array.isArray(said)) dict.set(key, said.map((one: unknown) => (typeof one === 'number' ? Math.min(Math.max(one, -LAST), LAST) : one)));
    }
    return extractWidths.call(this, dict, ...more);
  };

  for (const kind of ['readBlockTiff', 'readBlockPng'] as const) {
    const readBlock = rows[kind];
    rows[kind] = function () {
      const length = this.columns * this.colors * this.bits;
      // It would take this for some other length, or for none.
      if (!(length > 0 && length < 2 ** 31)) refuse(`${length} bits in a row`);
      readBlock.call(this);
    };
  }
}

/** Only the script of pdf.js itself can reach these. If a new version calls them something else, `endless.test.ts` fails. */
export const REFUSING = `(${refuseEndless})(PDFImage, MeshStreamReader, PDFFunction, PartialEvaluator, PredictorStream);\n`;
