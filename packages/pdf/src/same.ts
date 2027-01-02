import { PDFArray, PDFDict, PDFInvalidObject, PDFName, PDFRawStream, PDFRef, PDFStream, type PDFContext, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { breathe } from '@jackofsome/kit';
import { partsOf } from './write.ts';

const name = PDFName.of;

/** Behind these entries is what pages and drawings are drawn with: fonts, pictures, other drawings, colour spaces. */
const DRAWN_WITH = ['Resources', 'DR', 'Group'].map(name);
/** What a font says of itself as a whole: its name, its file, how high its letters are. */
const DESCRIPTOR = name('FontDescriptor');
/** Objects point to others, and those to others again. Nothing real goes as deep as this. */
const DEEPEST = 100;

/**
 * Keeps once what the document holds several times over: a font, a logo, a letterhead, a colour profile that every page
 * has a copy of. Programs that put files together leave them like that. Whatever pointed to one of the copies points to
 * the first of them afterwards, and `save` throws the others away.
 *
 * Only what is drawn with is taken together, and only if nothing else in the document leads to it. Two things are the
 * same if they say the same and hold the same bytes, and if all that they point to is the same as well. A page, a note,
 * a field, a layer or a part of the structure is told from another by which object it is, however alike the two are. So
 * those stay apart, and what points to one of them is never the same as what points to another.
 *
 * What a font says of itself as a whole goes only to fonts that are the same in everything else. If two fonts share it, pdf.js,
 * and with it Firefox, can take them for one: it compares some of what they say, and not how wide their letters are if nothing
 * else is said, nor where they stand in a line that goes down. The letters of the one then stood where those of the other belong.
 */
export async function keepOnce({ context }: PDFDocument): Promise<void> {
  const apart = await findApart(context);
  const objects = context.enumerateIndirectObjects();
  const inShort = shortForms(objects.flatMap(([ref, object]) => (object instanceof PDFRawStream && !apart.has(ref) ? [object.contents] : [])));
  /** The first of each kind, by all that it says and holds. */
  const firsts = new Map<string, PDFRef>();
  const kept = new Map<PDFRef, PDFRef>();

  /** What is kept in the place of an object: the first that is the same, and for the same `use`, or the object itself. */
  const keptFor = (ref: PDFRef, depth: number, use: string): PDFRef => {
    if (apart.has(ref) || kept.has(ref) || depth > DEEPEST) return kept.get(ref) ?? ref;
    // It stands for itself until more is known. So what leads back to itself is like nothing else.
    kept.set(ref, ref);
    const object = context.lookup(ref);
    pointToFirsts(object, depth);
    if (isLikeNoOther(object)) return ref;
    const said = `${object instanceof PDFRawStream ? `${inShort(object.contents) ?? ref} ${object.dict}` : object}${use}`;
    const first = firsts.get(said) ?? ref;
    firsts.set(said, first);
    kept.set(ref, first);
    return first;
  };
  /** Gives back what is to stand in the place of an object. By then all that is in it points to the first of its kind, so that the same words mean the same. */
  const pointToFirsts = (object: PDFObject | undefined, depth: number, use = ''): PDFObject | undefined => {
    if (object instanceof PDFRef) return keptFor(object, depth + 1, use);
    if (object instanceof PDFStream) pointToFirsts(object.dict, depth);
    if (object instanceof PDFDict) {
      const entries = object.entries().filter(([key]) => key !== DESCRIPTOR);
      for (const [key, value] of entries) object.set(key, pointToFirsts(value, depth + 1)!);
      const descriptor = object.get(DESCRIPTOR);
      if (descriptor) object.set(DESCRIPTOR, pointToFirsts(descriptor, depth + 1, entries.map(([key]) => `${key} ${object.get(key)}`).join(' '))!);
    }
    if (object instanceof PDFArray) for (const [index, value] of object.asArray().entries()) object.set(index, pointToFirsts(value, depth + 1)!);
    return object;
  };
  for (const [ref, object] of objects) {
    if (!apart.has(ref)) continue;
    pointToFirsts(object, 0);
    await breathe();
  }
}

/** All that is reached in any other way than as something to draw with. */
async function findApart(context: PDFContext): Promise<Set<PDFRef>> {
  const { Root, Info, Encrypt, ID } = context.trailerInfo;
  const apart = new Set<PDFRef>();
  const lists: PDFObject[] = [];
  const open: (PDFObject | undefined)[] = [Root, Info, Encrypt, ID];
  while (open.length > 0) {
    const object = open.pop();
    if (object instanceof PDFRef) {
      if (apart.has(object)) continue;
      apart.add(object);
      open.push(context.lookup(object));
      await breathe();
    } else if (object instanceof PDFDict) {
      for (const [key, value] of object.entries()) (DRAWN_WITH.includes(key) ? lists : open).push(value);
    } else {
      for (const part of partsOf(object)) open.push(part);
    }
  }
  // A program that adds a font to what one page is drawn with means that page alone, so each keeps a list of its own.
  for (const list of lists) if (list instanceof PDFRef) apart.add(list);
  return apart;
}

/** Whether more counts about an object than what it says and holds. */
function isLikeNoOther(object: PDFObject | undefined): boolean {
  if (object instanceof PDFRawStream) return isLikeNoOther(object.dict);
  if (object instanceof PDFArray) return object.asArray().some(isLikeNoOther);
  if (!(object instanceof PDFDict)) return !object || object instanceof PDFStream || object instanceof PDFInvalidObject;
  const has = (key: string) => object.has(name(key));
  // The structure of the text finds a drawing by its number. And a font whose letters are drawings may borrow what they
  // are drawn with from the page. Readers do that once for each font, so on another page it would show those of the first.
  return has('StructParent') || has('StructParents') || (has('CharProcs') && !has('Resources')) || object.values().some(isLikeNoOther);
}

/**
 * Whether two things say the same and hold the same bytes, and all that they lead to does as well, in the same places. Nothing
 * is like nothing.
 */
export function areAlike(context: PDFContext, one: PDFObject | undefined, other: PDFObject | undefined): boolean {
  const open = [[one, other]];
  /** What each object was held against. If it comes up again, it has to be against the same, so nothing is looked at twice. */
  const met = new Map<PDFObject, PDFObject>();
  for (let pair = open.pop(); pair; pair = open.pop()) {
    const [a, b] = pair.map((object) => context.lookup(object));
    if (a === b) continue;
    if (!a || !b || a.constructor !== b.constructor) return false;
    const before = met.get(a);
    if (before === b) continue;
    if (before) return false;
    met.set(a, b);
    if (a instanceof PDFRawStream && b instanceof PDFRawStream) {
      if (a.contents.length !== b.contents.length || !areSame(a.contents, b.contents)) return false;
      open.push([a.dict, b.dict]);
    } else if (a instanceof PDFDict && b instanceof PDFDict) {
      if (a.keys().length !== b.keys().length) return false;
      for (const [key, value] of a.entries()) open.push([value, b.get(key)]);
    } else if (a instanceof PDFArray && b instanceof PDFArray) {
      if (a.size() !== b.size()) return false;
      for (const [index, value] of a.asArray().entries()) open.push([value, b.get(index)]);
    } else if (String(a) !== String(b)) {
      return false;
    }
  }
  return true;
}

/**
 * Gives bytes in short: the same for the same bytes, and something else for others. Null if two that differ would come
 * out the same. Of most streams no other is as long, and those are not even read.
 */
function shortForms(all: Uint8Array[]): (bytes: Uint8Array) => string | null {
  const lengths = new Map<number, number>();
  for (const { length } of all) lengths.set(length, (lengths.get(length) ?? 0) + 1);
  const firsts = new Map<string, Uint8Array>();
  return (bytes) => {
    if (lengths.get(bytes.length) === 1) return String(bytes.length);
    const short = `${bytes.length}:${sum(bytes)}`;
    const first = firsts.get(short) ?? bytes;
    firsts.set(short, first);
    return first === bytes || areSame(first, bytes) ? short : null;
  };
}

// Both of these may go through many megabytes while the page stands still. So they do it in plain loops, and the sum is made of four bytes at a time.

/** Whether these are the same bytes. There are as many of the one as of the other. */
export function areSame(one: Uint8Array, other: Uint8Array): boolean {
  for (let at = 0; at < one.length; at++) if (one[at] !== other[at]) return false;
  return true;
}

/** A number made of all the bytes, which hardly any others give. */
function sum(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let value = 0;
  let at = 0;
  for (; at + 4 <= bytes.length; at += 4) {
    value = Math.imul(value ^ view.getInt32(at), 0x9e3779b1);
    value ^= value >>> 15;
  }
  for (; at < bytes.length; at++) value = Math.imul(value ^ bytes[at]!, 0x9e3779b1);
  return value;
}
