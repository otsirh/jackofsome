import {
  PDFArray, PDFDict, PDFHexString, PDFName, PDFNull, PDFNumber, PDFRawStream, PDFRef, type PDFContext, type PDFObject,
} from '@cantoo/pdf-lib';
import { asBytes, asText, lastPlaceOf } from './bytes.ts';
import { isForFilesOnly, Locked, lockIn, type KeyFor } from './lock.ts';
import { asObject, CutOff, integerIn, isInteger, isWord, Misplaced, Reader, Unreadable, unreadable, valueIn, Word, type Around, type Key } from './objects.ts';
import type { Repack } from './repack.ts';
import { leadsToPages, type FastStart } from './trust.ts';
import { isInBrotli, unpack } from './unpack.ts';

const name = PDFName.of;
const ROOT = name('Root');
const PAGES = name('Pages');
const COUNT = name('Count');
const ENCRYPT = name('Encrypt');
const ID = name('ID');
const TYPE = name('Type');
const METADATA = name('Metadata');
const EMBEDDED_FILE = name('EmbeddedFile');
const OF_THE_FILE = new Set<PDFObject | undefined>(['XRef', 'ObjStm'].map(name));

/** The standard allows no more objects in a file. A higher number is a damaged one, and readers do not go along with it. */
const MOST_OBJECTS = 8_388_607;

/** Where an object is. */
interface Place {
  /** The object was taken out, or never was. */
  isFree: boolean;
  /** It is packed into a stream with others. Then `at` is the number of that stream, and `generation` its place in there. */
  isPacked: boolean;
  /** Counted from the heading of the file. Zero is no place. */
  at: number;
  generation: number;
}

/** Where a stream is that is not in a pack: its object, and the content in it. With what it takes to unlock it there. */
export interface StreamPlace {
  at: number;
  from: number;
  to: number;
  key?: Key;
}

const streams = new WeakMap<PDFRawStream, StreamPlace>();
/** Where this stream was in its file, counted from the heading. Nothing if it does not come from one that was read here. */
export const placeOfStream = (stream: PDFRawStream): StreamPlace | undefined => streams.get(stream);

/** What is in a pack. The first thing that cannot be read is the end of it. */
interface Pack {
  objects: PDFObject[];
  damage?: Unreadable;
}

/**
 * Lists of contents, or packs, that are packed with Brotli. That can only be undone elsewhere, and nothing here waits. So
 * whoever reads the file has them packed anew, and then begins again, with the streams that came of them.
 */
export class InBrotli extends Error {
  constructor(readonly streams: ReadonlyMap<number, PDFRawStream>) {
    super('A list of contents or a pack has to be packed anew');
  }
}

/** What this gives, or nothing where the file cannot be read. */
export function tried<Result>(read: () => Result): Result | undefined {
  try {
    return read();
  } catch (error) {
    if (error instanceof Unreadable) return undefined;
    throw error;
  }
}

/**
 * The objects of a file, each from the place where pdf.js finds it (its class XRef). A file may hold an object more than
 * once: a change can be saved at its end, and the old version stays where it was. Which one counts is said by the list of
 * contents. pdf-lib does not look at that. It takes the last version that it comes across, and a page that nobody has
 * seen gets into the new file. Only if the list leads astray does pdf.js look through the file by itself, and then so does this.
 */
export class Places implements Around {
  private readonly places = new Map<number, Place>();
  /** What has been read and is no stream. pdf.js reads each object once, whatever it is asked for later. */
  private readonly taken = new Map<number, PDFObject>();
  private readonly packs = new Map<number, Pack>();
  /** The references that are being followed right now. */
  private readonly followed = new Set<PDFRef>();
  /** The places of the lists of contents that are still to be read. */
  private lists: number[] = [];
  /** The packed ones among them that something other than another list has led to. */
  private readonly packedLists = new Set<number>();
  /** The dictionary of the list that was read first. That one counts most. */
  private newest?: PDFDict;
  /** Whether an older generation is as good as the one that is asked for. */
  private takesOlder = false;
  /** Whether a reference was read that asks for another generation than there is. */
  private hasStray = false;
  /** What locks the file, as it is written there. */
  private lock?: string;
  /** The same for a new file, if the attached files are locked and nobody has a key. They come out of here as they are. */
  private kept?: PDFDict;
  /** Where the file says something about itself, for other programs. */
  private description?: PDFObject;
  /** What has to be packed anew before this can go on. */
  private readonly waiting = new Map<number, PDFRawStream>();

  /** `file` begins with its heading, if it has one. `anew`: what was `InBrotli` before, and has been packed anew, if it could be. */
  constructor(
    private readonly file: Uint8Array, readonly context: PDFContext, private readonly isListWrong: boolean,
    private readonly keyFor?: KeyFor, private readonly anew: ReadonlyMap<number, PDFRawStream> = new Map(),
  ) {}

  /** Reads everything that counts into the context. `rest` is called after each object, and may wait. Nothing stays in Brotli. */
  async takeAll(rest: () => Promise<void> | undefined, repack: Repack): Promise<void> {
    const { context, places, taken } = this;
    const trailer = this.findTrailer();
    const known = new Set(taken.keys());
    // Before that was known, references to older generations were read as they are written.
    if (this.takesOlder) this.forget();
    const inBrotli: PDFRawStream[] = [];
    for (const [number, place] of places) {
      if (number < 1 || !this.placeOf(number)) continue;
      const ref = PDFRef.of(number, place.isPacked ? 0 : place.generation);
      const object = this.take(ref, place);
      // pdf-lib leaves out of a new file whatever says that it is a list of contents or a pack. Nothing asks for those of
      // this file any more, and what a page draws is neither, whatever it says.
      if (object instanceof PDFRawStream && OF_THE_FILE.has(tried(() => valueIn(object.dict, this, TYPE)))) object.dict.delete(TYPE);
      // Of an attached file that is still locked nobody can change a byte.
      const isLocked = this.kept && object instanceof PDFRawStream && object.dict.get(TYPE) === EMBEDDED_FILE;
      if (object instanceof PDFRawStream && !isLocked && tried(() => isInBrotli(object.dict, this))) inBrotli.push(object);
      context.assign(ref, object);
      await rest();
    }
    await repack(inBrotli, this);
    // An object that was taken out is there again if the list still leads to its place in a pack.
    for (const [number, object] of taken) if (!this.placeOf(number)) context.assign(PDFRef.of(number), object);

    // The trailer was read before it was known where everything is.
    const entries = context.obj(Object.fromEntries(['Root', 'Info', 'ID'].map((key) => [key, trailer.get(name(key))])));
    for (const [key, value] of entries.entries()) if (value instanceof PDFRef) entries.set(key, this.refTo(value.objectNumber, value.generationNumber));
    if (this.hasStray) this.mendStrays([entries, ...context.enumerateIndirectObjects().map(([, object]) => object)], known);
    context.trailerInfo = { Root: entries.get(ROOT), Info: entries.get(name('Info')), Encrypt: this.kept && context.register(this.kept), ID: entries.get(ID) };
  }

  /**
   * pdf.js does not follow a reference that asks for another generation than there is. In the new file it would: the
   * object may be packed then, and nobody asks for the generation of what is packed. Only what it already had when it
   * found the pages (`known`) does it give in any case.
   */
  private mendStrays(open: PDFObject[], known: ReadonlySet<number>): void {
    let nowhere: PDFRef | undefined;
    const mended = (value: PDFObject): PDFObject => {
      if (!(value instanceof PDFRef) || !this.isStray(value.objectNumber, value.generationNumber)) return value;
      if (known.has(value.objectNumber)) return PDFRef.of(value.objectNumber, this.places.get(value.objectNumber)!.generation);
      return (nowhere ??= this.context.register(unreadable()));
    };
    while (open.length > 0) {
      const object = open.pop()!;
      if (object instanceof PDFRawStream) open.push(object.dict);
      if (object instanceof PDFDict) for (const [key, value] of object.entries()) object.set(key, mended(value));
      if (object instanceof PDFArray) object.asArray().forEach((value, index) => object.set(index, mended(value)));
      if (object instanceof PDFDict || object instanceof PDFArray) for (const part of object instanceof PDFDict ? object.values() : object.asArray()) open.push(part);
    }
  }

  /** An object for the new file. */
  private take(ref: PDFRef, place: Place): PDFObject {
    try {
      return this.look(ref) ?? PDFNull;
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
      // It may be in a pack that is damaged further on.
      return this.taken.get(ref.objectNumber) ?? unreadable(this.written(ref, place));
    }
  }

  /** What is written of an object that cannot be read. Nothing if it is packed, or if something else is in its place. */
  private written({ objectNumber, generationNumber }: PDFRef, { isPacked, at }: Place): Uint8Array {
    const { file } = this;
    const [heading, number, generation] = /^\s*(\d+)\s+(\d+)\s+obj\s*/.exec(asText(file.subarray(at, at + 80))) ?? [];
    if (isPacked || !heading || Number(number) !== objectNumber || Number(generation) !== generationNumber) return new Uint8Array();
    const from = at + heading.length;
    const to = placeOf(ENDOBJ, file, from);
    return file.subarray(from, to < 0 ? file.length : to);
  }

  private forget(): void {
    this.taken.clear();
    this.packs.clear();
  }

  refTo(number: number, generation: number): PDFRef {
    const place = this.placeOf(number);
    // Nobody asks for the generation of something that is packed.
    const own = !place ? generation : place.isPacked ? 0 : this.takesOlder ? Math.min(place.generation, generation) : generation;
    this.hasStray ||= this.isStray(number, own);
    // Something may point to an object that is not there, and that is nothing. pdf-lib gives a new object the number after
    // the last one that is there. With the number of the missing one, what points to it would then have the new object: the
    // text of a page would come out in another font, as letters without a meaning.
    if (number <= MOST_OBJECTS) this.context.largestObjectNumber = Math.max(this.context.largestObjectNumber, number);
    return PDFRef.of(number, own);
  }

  private isStray(number: number, generation: number): boolean {
    const place = this.placeOf(number);
    return place !== undefined && !place.isPacked && place.generation !== generation;
  }

  look(ref: PDFRef): PDFObject | undefined {
    const known = this.taken.get(ref.objectNumber);
    if (known) return known;
    const place = this.placeOf(ref.objectNumber);
    // Something that is needed to read itself is nothing.
    if (!place || this.followed.delete(ref)) return undefined;
    this.followed.add(ref);
    try {
      return place.isPacked ? this.packed(place) : this.plain(ref, place);
    } finally {
      this.followed.delete(ref);
    }
  }

  private placeOf(number: number): Place | undefined {
    const place = this.places.get(number);
    return place && !place.isFree && place.at !== 0 ? place : undefined;
  }

  /** Reads an object that is not packed. */
  private plain(ref: PDFRef, place: Place, end = this.file.length): PDFObject {
    const { objectNumber: number, generationNumber: asked } = ref;
    const { at, generation } = place;
    if (generation !== asked && !(this.takesOlder && generation < asked)) throw new Misplaced('It is there in another generation');
    const anew = this.anew.get(this.keyOf(at));
    if (anew) return anew;
    const reader = new Reader(this, this.file, at, end);
    const heading = [reader.next(), reader.next(), reader.next()] as const;
    const word = heading[2] instanceof Word ? heading[2].text : '';
    if (heading[0] !== number || heading[1] !== generation || !word.startsWith('obj')) throw new Misplaced('Something else is there');
    if (word !== 'obj') {
      // Without a space after the word pdf.js takes only a number.
      const value = Number.parseInt(word.slice(3), 10);
      if (Number.isNaN(value)) throw new Misplaced('Something else is there');
      return PDFNumber.of(value);
    }
    if (this.lock) reader.key = this.keyFor?.(number, generation, ref === this.description);
    const object = asObject(reader.next());
    if (reader.isOpenText) {
      // Nothing ends this text, and pdf.js takes the rest of the file for a part of it. All of that would be there to read in
      // a new file, also what is to be left out of it. So the text ends where its object does. The first heading is its own.
      const [, next] = asText(this.file.subarray(at, end)).matchAll(/(?<!\d)\d+\s+\d+\s*obj|endobj/g);
      if (next) return this.plain(ref, place, at + next.index);
    }
    if (object instanceof PDFRawStream) streams.set(object, { at, ...reader.content!, key: reader.key });
    else this.taken.set(number, object);
    return object;
  }

  /** By this a stream is known that has to be packed anew: its place, below zero once that is unlocked. Before, something else was in it. */
  private keyOf(at: number): number {
    return this.lock === undefined ? at : -at;
  }

  /** Whether this list or pack has to wait until it is packed anew. What could not be is damaged, and then to pdf.js there is nothing in it. */
  private hasToWait(stream: PDFRawStream, at: number): boolean {
    if (!isInBrotli(stream.dict, this)) return false;
    const key = this.keyOf(at);
    if (this.anew.has(key)) throw new Unreadable('This is packed with Brotli, and damaged');
    this.waiting.set(key, stream);
    return true;
  }

  /** The lists lead to one another, and each says where the next one is without being unpacked. So they can go together. */
  private waitForLists(): void {
    if (this.waiting.size > 0) throw new InBrotli(this.waiting);
  }

  /** One pack has to wait, and so the others go with it. */
  private waitForPacks(): never {
    for (const number of new Set(Array.from(this.places.values(), ({ isPacked, at }) => (isPacked ? at : 0)))) {
      const place = this.placeOf(number);
      const pack = place && !place.isPacked && tried(() => this.look(PDFRef.of(number)));
      if (pack instanceof PDFRawStream) tried(() => this.hasToWait(pack, place!.at));
    }
    throw new InBrotli(this.waiting);
  }

  private packed(place: Place): PDFObject {
    const { objects, damage } = this.packs.get(place.at) ?? this.openPack(place.at);
    if (damage) throw damage;
    const object = objects[place.generation];
    if (!object) throw new Misplaced('There are not so many objects in the pack');
    return object;
  }

  /** Reads what is in a pack, one object after the other. */
  private openPack(number: number): Pack {
    const stream = this.look(PDFRef.of(number));
    const dict = stream instanceof PDFRawStream ? stream.dict : undefined;
    const first = dict && integerIn(valueIn(dict, this, name('First')));
    const count = dict && integerIn(valueIn(dict, this, name('N')));
    if (first === undefined || count === undefined || count < 0) throw new Unreadable('This is no pack');
    const { isPacked, at } = this.placeOf(number)!;
    if (!isPacked && this.hasToWait(stream as PDFRawStream, at)) this.waitForPacks();
    const plain = unpack(stream as PDFRawStream, this);
    // If it is not really packed, the last object may go on in the file after the end of the stream.
    const place = streams.get(stream as PDFRawStream);
    const { bytes, from } = place && !place.key && plain === (stream as PDFRawStream).contents ? { bytes: this.file, from: place.from } : { bytes: plain, from: 0 };

    const pack: Pack = { objects: [] };
    try {
      // In front is the number of each object, and where it begins.
      const list = new Reader(this, bytes, from, from + plain.length);
      const numbers: number[] = [];
      const starts: number[] = [];
      while (numbers.length < count) {
        const [own, start] = [list.next(), list.next()];
        if (!isInteger(own) || !isInteger(start)) throw new Unreadable('This is no number of an object in a pack');
        // The list of contents may be wrong about where in the pack an object is. What the pack says counts.
        const place = this.placeOf(own);
        if (place?.at === number) place.generation = numbers.length;
        numbers.push(own);
        starts.push(start);
      }
      for (const [index, start] of starts.entries()) {
        const next = starts[index + 1] ?? NaN;
        if (next < start) throw new Unreadable('The objects in the pack are not in their order');
        // Each ends where the next one begins, even if it is not complete. The last one goes on as far as there is something.
        const object = asObject(new Reader(this, bytes, from + first + start, from + first + next || bytes.length).next());
        pack.objects.push(object);
        const place = this.places.get(numbers[index]!);
        if (!(object instanceof PDFRawStream) && place?.at === number && place.generation === index) this.taken.set(numbers[index]!, object);
      }
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
      pack.damage = error;
    }
    // Also if nothing in it can be read: it is opened for each object that should be there.
    this.packs.set(number, pack);
    return pack;
  }

  /** The dictionary that leads to everything else in the file. */
  private findTrailer(): PDFDict {
    const fast = tried(() => this.fastStart());
    this.lists = [this.lastList(fast)];
    const trailer = this.readLists();
    this.waitForLists();
    const catalog = trailer && this.catalogOf(trailer);
    if (trailer && catalog && !this.isListWrong && leadsToPages(catalog, this, fast)) return trailer;
    this.lists = [this.lastList(fast)];
    const found = this.lookThrough();
    if (!this.catalogOf(found)) throw new Unreadable('The file does not say where its pages are');
    return found;
  }

  /** The catalog of the file, if there is a list of pages in it. */
  private catalogOf(trailer: PDFDict): PDFDict | undefined {
    this.unlock(trailer);
    const catalog = tried(() => valueIn(trailer, this, ROOT));
    this.description = catalog instanceof PDFDict ? catalog.get(METADATA) : undefined;
    const pages = catalog instanceof PDFDict ? tried(() => valueIn(catalog, this, PAGES)) : undefined;
    return pages instanceof PDFDict ? (catalog as PDFDict) : undefined;
  }

  /** From here on everything is unlocked, if there is a lock. What pdf.js has once found to be locked stays so. */
  private unlock(trailer: PDFDict): void {
    const written = tried(() => valueIn(trailer, this, ENCRYPT));
    if (!(written instanceof PDFDict)) return;
    const lock = lockIn(written, this);
    const ids = valueIn(trailer, this, ID);
    const id = (ids instanceof PDFArray && ids.get(0)) || PDFHexString.of('');
    if (!this.keyFor && !isForFilesOnly(lock)) throw new Locked(lock, id);
    const own = `${lock} ${id}`;
    if (this.lock === own) return;
    if (this.lock) throw new Error('The file is locked in two ways');
    this.lock = own;
    if (!this.keyFor) this.kept = lock;
    // What was read up to here was still locked.
    this.forget();
  }

  /** What a file says at its beginning if it can be shown before all of it has come. pdf.js then goes by the list of contents there. */
  private fastStart(): FastStart | undefined {
    const { file } = this;
    // pdf.js reads on after the version, which is not longer than this.
    const [heading] = /^%PDF-[^\0- ]{0,7}[^]/.exec(asText(file.subarray(0, 20))) ?? [''];
    const reader = new Reader(this, file, heading.length, file.length, { noStreams: true });
    const [number, generation, word, dict] = [reader.next(), reader.next(), reader.next(), reader.next()];
    if (!isInteger(number) || !isInteger(generation) || !isWord(word, 'obj') || !(dict instanceof PDFDict)) return undefined;
    const said = (key: string) => integerIn(dict.get(name(key), true)) ?? 0;
    const mark = dict.get(name('Linearized'));
    const hints = dict.get(name('H'));
    const areHints = hints instanceof PDFArray && [2, 4].includes(hints.size()) && hints.asArray().every((hint) => (integerIn(hint) ?? 0) > 0);
    const isRight = mark instanceof PDFNumber && mark.asNumber() > 0 && said('L') === file.length && areHints && ['O', 'E', 'N', 'T'].every((key) => said(key) > 0);
    const index = dict.get(name('P'), true) ? integerIn(dict.get(name('P'))) ?? -1 : 0;
    return isRight && index >= 0 ? { object: said('O'), index, count: said('N') } : undefined;
  }

  /** Where the list of contents is that counts most. */
  private lastList(fast: FastStart | undefined): number {
    const { file } = this;
    if (fast) {
      const end = asText(file.subarray(0, 1024)).indexOf('endobj');
      let at = end < 0 ? 0 : end + 6;
      while (end >= 0 && [9, 10, 13, 32].includes(file[at]!)) at++;
      return at;
    }
    const at = lastPlaceOf(STARTXREF, file);
    if (at < 0) return 0;
    const [, place] = /^[\t\n\r ]*([ -9]*)/.exec(asText(file.subarray(at + STARTXREF.length, at + 1024)))!;
    return Number.parseInt(place!, 10) || 0;
  }

  /** Reads the lists that are waiting, and all that they lead to. Gives the dictionary of the one that counts most. */
  private readLists(): PDFDict | undefined {
    const met = new Set<number>();
    for (let at = this.lists.shift(); at !== undefined; at = this.lists.shift()) {
      if (met.has(at)) continue;
      met.add(at);
      // What could be read of a damaged one counts all the same.
      const own = at;
      tried(() => this.readList(own));
    }
    return this.newest;
  }

  private readList(at: number): void {
    const reader = new Reader(this, this.file, at);
    const first = reader.next();
    let dict: PDFDict;
    if (isWord(first, 'xref')) {
      this.readTable(reader);
      const trailer = reader.next();
      if (!(trailer instanceof PDFDict || trailer instanceof PDFRawStream)) throw new Unreadable('The table has no trailer');
      dict = trailer instanceof PDFDict ? trailer : trailer.dict;
      this.newest ??= dict;
      // The table is for old readers. For all others it leads to a packed list, which has more in it.
      const packed = integerIn(valueIn(dict, this, name('XRefStm')));
      if (packed !== undefined && !this.packedLists.has(packed)) {
        this.packedLists.add(packed);
        this.lists.push(packed);
      }
    } else {
      const stream = this.anew.get(this.keyOf(at)) ?? (isInteger(first) && isInteger(reader.next()) && isWord(reader.next(), 'obj') && reader.next());
      if (!(stream instanceof PDFRawStream)) throw new Unreadable('There is no list of contents here');
      if (!this.hasToWait(stream, at)) this.readPackedList(stream);
      dict = stream.dict;
      this.newest ??= dict;
    }
    const previous = valueIn(dict, this, name('Prev'));
    const place = previous instanceof PDFRef ? previous.objectNumber : integerIn(previous);
    if (place !== undefined) this.lists.push(place);
  }

  /** The first list that says something of an object counts. The others are older. */
  private add(number: number, place: Place): void {
    if (!this.places.has(number)) this.places.set(number, place);
  }

  private readTable(reader: Reader): void {
    for (let first = reader.next(); !isWord(first, 'trailer'); first = reader.next()) {
      const count = reader.next();
      if (!isInteger(first) || !isInteger(count)) throw new Unreadable('A part of the table does not say what is in it');
      let from = first;
      for (let index = 0; index < count; index++) {
        const [at, generation, kind] = [reader.next(), reader.next(), reader.next()];
        const isFree = isWord(kind, 'f');
        if (!isInteger(at) || !isInteger(generation) || !(isFree || isWord(kind, 'n'))) throw new Unreadable('This is no line of the table');
        // Some programs count from one here. The free one in front is always number zero.
        if (index === 0 && isFree && first === 1) from = 0;
        this.add(from + index, { isFree, isPacked: false, at, generation });
      }
    }
    if (this.places.get(0)?.isFree === false) throw new Unreadable('There is no object number zero');
  }

  private readPackedList(stream: PDFRawStream): void {
    const { dict } = stream;
    const widths = valueIn(dict, this, name('W'));
    const index = valueIn(dict, this, name('Index'));
    if (!(widths instanceof PDFArray)) throw new Unreadable('The list does not say how it is packed');
    const [kindWidth = -1, atWidth = -1, generationWidth = -1] = widths.asArray().map(integerIn);
    const areRight = Math.min(kindWidth, atWidth, generationWidth) >= 0 && kindWidth + atWidth + generationWidth > 0;
    if (index && index !== PDFNull && !(index instanceof PDFArray)) throw new Error('Nobody can tell what is in the list');
    // Pairs of the first number, and how many there are from there on.
    const parts = index instanceof PDFArray ? index.asArray().map(integerIn) : [0, integerIn(valueIn(dict, this, name('Size')))];

    const rows = unpack(stream, this);
    let next = 0;
    const field = (width: number): number => {
      let value = 0;
      for (const end = next + width; next < end; next++) {
        if (next >= rows.length) throw new Unreadable('The list ends too early');
        value = value * 256 + rows[next]!;
      }
      return value;
    };
    for (let part = 0; part < parts.length; part += 2) {
      const [first, count] = [parts[part], parts[part + 1]];
      if (first === undefined || count === undefined || !areRight) throw new Unreadable('A part of the list does not say what is in it');
      for (let row = 0; row < count; row++) {
        // Of the first and the last of these pdf.js takes 32 bits, however many there are.
        const kind = kindWidth === 0 ? 1 : field(kindWidth) | 0;
        const at = field(atWidth);
        const generation = field(generationWidth) | 0;
        if (kind < 0 || kind > 2) throw new Unreadable('This is no line of the list');
        this.add(first + row, { isFree: kind === 0, isPacked: kind === 2, at, generation });
      }
    }
  }

  /**
   * Looks through the file for objects, without the list of contents. Of two versions with the same generation the later
   * one counts, unless it is cut off. What is packed still has to be found by the packed lists, as far as they can be
   * read. Gives the trailer that leads to pages. Every step is as in pdf.js (`indexObjects`), also where it is odd.
   */
  private lookThrough(): PDFDict {
    this.places.clear();
    this.forget();
    const text = asText(this.file);
    const trailers: number[] = [];
    const lists: number[] = [];
    const found = (pattern: RegExp, from: number) => {
      pattern.lastIndex = from;
      return pattern.exec(text);
    };
    /** After this word, or before anything else that ends what was there. */
    const after = (word: string, end: RegExpExecArray | null) => (!end ? text.length : end.index + (end[1] === word ? word.length + 1 : 0));

    for (let at = 0; at < text.length; ) {
      const gap = found(/[\t\n\r ]+|%[^\n\r]*/y, at);
      if (gap) {
        at += gap[0].length;
        continue;
      }
      let [token] = found(/[^\n\r<]*/y, at)!;
      // pdf.js leaves out the last character of the file.
      if (at + token.length === text.length) token = token.slice(0, -1);
      const start = at + token.length;
      const [heading, number, generation] = /^(\d+)\s+(\d+)\s+obj\b/.exec(token) ?? [];
      if (/^xref(?:\s|$)/.test(token)) {
        const trailer = text.indexOf('trailer', at);
        const end = trailer < 0 ? -1 : text.indexOf('startxref', trailer);
        if (trailer >= 0) trailers.push(trailer);
        at = end < 0 ? text.length : end;
      } else if (heading) {
        const place = { isFree: false, isPacked: false, at, generation: Number(generation) | 0 };
        const known = this.places.get(Number(number) | 0);
        if (!known || (known.generation === place.generation && !this.isCutOff(start))) this.places.set(Number(number) | 0, place);
        const end = after('endobj', found(/\b(endobj|\d+\s+\d+\s+obj|xref|trailer\s*<<)\b/g, start));
        const own = text.slice(at, end);
        const mark = own.indexOf('/XRef');
        if (mark >= 0 && own.charCodeAt(mark + 5) < 64) {
          lists.push(at);
          this.packedLists.add(at);
        }
        at = end;
      } else if (/^trailer(?:\s|$)/.test(token)) {
        trailers.push(at);
        at = after('startxref', found(/\b(startxref|\d+\s+\d+\s+obj)\b/g, start));
      } else {
        at = start + 1;
      }
    }

    for (const list of lists) {
      this.lists.push(list);
      this.readLists();
    }
    this.waitForLists();
    return this.chooseTrailer(trailers);
  }

  /** Whether the file ends in the middle of the object that begins here. */
  private isCutOff(from: number): boolean {
    try {
      new Reader(this, this.file, from, this.file.length, { noStreams: true }).next();
      return false;
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
      return error instanceof CutOff;
    }
  }

  /** The best trailer has everything, and leads to pages. Of those that only lead to pages it is the last one. */
  private chooseTrailer(places: number[]): PDFDict {
    const dicts = places.flatMap((at) => {
      const reader = new Reader(this, this.file, at, this.file.length, { openEnded: true });
      const dict = isWord(reader.next(), 'trailer') && reader.next();
      return dict instanceof PDFDict ? [dict] : [];
    });
    const has = (dict: PDFDict, key: PDFName) => dict.get(key, true) !== undefined;
    const isLocked = dicts.some((dict) => has(dict, ENCRYPT));
    let best: PDFDict | undefined;
    for (const isSecondTime of [false, true]) {
      let hasFailed = false;
      this.takesOlder = isSecondTime;
      for (const dict of dicts) {
        try {
          const catalog = valueIn(dict, this, ROOT);
          const pages = catalog instanceof PDFDict ? valueIn(catalog, this, PAGES) : undefined;
          if (!(pages instanceof PDFDict)) continue;
          const isCounted = integerIn(valueIn(pages, this, COUNT)) !== undefined;
          if (isCounted && (!isLocked || has(dict, ENCRYPT)) && has(dict, ID)) return dict;
          best = dict;
        } catch (error) {
          if (!(error instanceof Unreadable)) throw error;
          hasFailed = true;
        }
      }
      if (!hasFailed) break;
    }
    best ??= this.newest;
    if (best) return best;
    // Without any trailer, whatever names a catalog is as good as one.
    for (const number of dicts.length > 0 ? [] : [...this.places.keys()].sort((one, other) => one - other)) {
      const object = tried(() => this.look(PDFRef.of(number, this.places.get(number)!.generation)));
      const dict = object instanceof PDFRawStream ? object.dict : object;
      if (dict instanceof PDFDict && has(dict, ROOT)) return dict;
    }
    throw new Unreadable('The file does not say where its catalog is');
  }
}

const STARTXREF = asBytes('startxref');
const ENDOBJ = asBytes('endobj');

/** Where in a file this part of it is, the first time from here on. Less than zero if it is not there. */
function placeOf(part: Uint8Array, file: Uint8Array, from: number): number {
  let at = file.indexOf(part[0]!, from);
  while (at >= 0 && part.some((byte, index) => byte !== file[at + index])) at = file.indexOf(part[0]!, at + 1);
  return at;
}
