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

/** Something that has commands in it: a page, a drawing on it, a pattern, or a letter that is a drawing. */
interface Reading {
  /** The same for all that is read for one page. */
  task: object;
  stream: { dict?: { objId?: string } | null };
  /** The numbers of the objects that this one is drawn in. */
  prevRefs?: Iterable<string> | null;
}

/** What it reads commands with, the text among them, and the widths of the characters of a font, and their heights. */
interface Evaluator {
  xref: { fetchIfRef(object: unknown): unknown };
  getOperatorList(given: Reading): Promise<unknown>;
  getTextContent(given: Reading): Promise<unknown>;
  extractWidths(dict: Entries, ...more: unknown[]): unknown;
  /** Takes the font by its name, or the font itself. */
  loadFont(name: string, font: unknown, resources: { get(key: 'Font'): { getRaw(name: string): unknown } | undefined }, ...more: unknown[]): Promise<unknown>;
  clone(options: object): Evaluator;
}

/** A font that it has read. If each letter of it is a drawing, `loadType3Data` reads these, with a copy of the evaluator. */
interface LoadedFont {
  dict: object;
  loadType3Data(evaluator: Evaluator, ...more: unknown[]): Promise<void>;
}
interface LoadedFonts {
  prototype: LoadedFont;
  new(given: { loadedName: string; font: unknown; dict: object }): LoadedFont;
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
  { prototype: evaluator }: { prototype: Evaluator }, { prototype: rows }: { prototype: Rows },
  Loaded: LoadedFonts, NoFont: new (why: string) => unknown,
): void {
  /** It counts in 32 bits. Of a longer value it keeps only the end, and that says nothing. */
  const MOST_BITS = 32;
  /** Half as many are enough for a page of 200 inches in the finest print, and most programs take no larger one. */
  const LONGEST_SIDE = 1e6;
  const refuse = (what: string): never => {
    throw new Error(`No file can mean ${what}`);
  };
  // For a stencil with a side below zero, pdf.js gives away the one empty piece of memory that everything packed begins with. No packed
  // stream could be read after that, not even one of another file.
  const isSide = (side: unknown) => !(Number(side) > LONGEST_SIDE || Number(side) < 0);
  const measure = (width: unknown, height: unknown) => {
    if (!isSide(width) || !isSide(height)) refuse(`a picture of ${width} by ${height} dots`);
  };

  const { createMask, prototype: picture } = pictures;
  pictures.createMask = function (given) {
    const { dict } = given.image;
    const [width, height] = [dict.get('W', 'Width'), dict.get('H', 'Height')];
    measure(width, height);
    // If it is a letter, pdf.js goes along its edge from dot to dot, and with a part of one in a row it never gets back to where it began.
    if (Number(width) % 1 > 0 || Number(height) % 1 > 0) refuse(`a stencil of ${width} by ${height} dots`);
    return createMask.call(this, given);
  };
  const { createImageData, getComponents } = picture;
  picture.createImageData = function (...how) {
    measure(this.drawWidth, this.drawHeight);
    // Of a JPEG with these it unpacks nothing, and gives away that same piece of memory.
    if (this.bpc < 0) refuse(`${this.bpc} bits for a value`);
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

  // A drawing can have others in it, and is read anew each time that it is drawn. If each of them has the next one twice, a few
  // lines have millions of them. So those are counted that are in a drawing which was there before. The same little sign in a
  // million places is none of them: a chart can have that, and all the places are in the file.
  const MOST_REPEATED = 100_000;
  const tasks = new WeakMap<object, { seen: Set<string>; again: Set<string>; repeated: number; isTold?: boolean }>();
  for (const kind of ['getOperatorList', 'getTextContent'] as const) {
    const readAll = evaluator[kind];
    evaluator[kind] = async function (given) {
      const { task, stream, prevRefs } = given;
      if (!tasks.has(task)) tasks.set(task, { seen: new Set(), again: new Set(), repeated: 0 });
      const known = tasks.get(task)!;
      const around = Array.from(prevRefs ?? []);
      if (around.some((id) => known.again.has(id))) known.repeated++;
      // From here on none is read any more, or each of a million would still be looked into. Whoever asks for one gets it with
      // nothing in it: pdf.js does not find back to where it was after an error in there.
      if (around.length > 0 && known.repeated > MOST_REPEATED) {
        if (!known.isTold) console.warn(`Warning: ${kind} - ignoring XObject: No file can mean drawings in drawings without an end`);
        known.isTold = true;
        return undefined;
      }
      const id = stream.dict?.objId;
      if (id) (known.seen.has(id) ? known.again : known.seen).add(id);
      return readAll.call(this, given);
    };
  }

  // The letters of a font can be drawings, and these can have letters of other fonts in them. pdf.js waits for those fonts first. It
  // sees if that goes round in a circle from one font, but not if it has begun with two of them at the same time, as with two notes
  // on a page, or if the font has no number of its own. Then each waits for the other. So whatever would close a circle gets a
  // font without letters. That is what pdf.js gives as well where it sees it.
  /** The font whose letters an evaluator reads. */
  const inLetters = new WeakMap<Evaluator, object>();
  /** The fonts that have letters of these others in theirs. There is no circle among them. */
  const needed = new WeakMap<object, Set<object>>();
  const needs = (one: object, other: object): boolean => {
    const all = new Set([one]);
    // It goes on with those that come in meanwhile.
    for (const font of all) for (const next of needed.get(font) ?? []) all.add(next);
    return all.has(other);
  };
  const { loadType3Data } = Loaded.prototype;
  Loaded.prototype.loadType3Data = function (around, ...more) {
    const clone = (options: object) => {
      const own = around.clone(options);
      inLetters.set(own, this.dict);
      return own;
    };
    return loadType3Data.call(this, Object.create(around, { clone: { value: clone } }) as Evaluator, ...more);
  };
  const { loadFont } = evaluator;
  evaluator.loadFont = async function (name, given, resources, ...more) {
    const font = inLetters.get(this);
    let wanted: unknown;
    try {
      wanted = font && this.xref.fetchIfRef(given ?? resources.get('Font')?.getRaw(name));
    } catch {
      // Of what it cannot find, pdf.js says so itself.
    }
    if (font && wanted instanceof Object) {
      if (!needed.has(font)) needed.set(font, new Set());
      const known = needed.get(font)!;
      if (!known.has(wanted) && needs(wanted, font)) {
        console.warn(`Warning: loadFont - ignoring font "${name}": No file can mean a font that is written in itself`);
        return new Loaded({ loadedName: 'g_font_error', font: new NoFont(`Font "${name}" is not available.`), dict: wanted });
      }
      known.add(wanted);
    }
    return loadFont.call(this, name, given, resources, ...more);
  };

  const { extractWidths } = evaluator;
  evaluator.extractWidths = function (dict, ...more) {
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
export const REFUSING = `(${refuseEndless})(PDFImage, MeshStreamReader, PDFFunction, PartialEvaluator, PredictorStream, TranslatedFont, ErrorFont);\n`;
