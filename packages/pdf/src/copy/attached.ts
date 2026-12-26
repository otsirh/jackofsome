import {
  PDFArray, PDFBool, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFString,
  type PDFContext, type PDFDocument, type PDFObject,
} from '@cantoo/pdf-lib';
import { uniqueNames } from '@jackofsome/kit';
import { fileIn } from '../objects.ts';
import { areSame } from '../same.ts';
import { partsOf } from '../write.ts';
import { namesIn, textIn } from './names.ts';

const name = PDFName.of;

/** What goes into a dictionary, written the short way. */
type Entries = NonNullable<Parameters<PDFContext['stream']>[1]>;

/**
 * A file that is attached to a document as a whole, such as the data of an electronic invoice. Readers list it, and no page
 * shows that it is there. Nothing here leads back to the document, so that one can be let go of.
 */
export interface Attached {
  /** What readers call it, without the folder that it lay in on somebody's computer. */
  name: string;
  /** What it is about, and what it is to the document. */
  about: Entries;
  /** The file itself, packed the way it came. */
  contents: Uint8Array;
  /** How that is unpacked, and the type and the dates of the file. */
  packing: Entries;
  /** The document counts it as a part of itself (`AF`), as an invoice does its data. */
  isAssociated: boolean;
}

/** A file can be there once for each system, and be called something else on each. The first of these counts, as it does to pdf.js. */
const SYSTEMS = ['UF', 'F', 'Unix', 'Mac', 'DOS'].map(name);

/**
 * The files that are attached to the document as a whole, in the order in which it lists them. A file with a mark on a page
 * is not among them, since it belongs to that page. Neither is one that hangs on a page, a picture or a formula without any
 * mark, because no reader tells that it is there, nor one that is still locked.
 */
export function attachedTo(doc: PDFDocument): Attached[] {
  const { catalog } = doc;
  const locked = lockedFiles(doc);
  const names = catalog.lookup(name('Names'));
  const listed = names instanceof PDFDict ? [...namesIn(names.lookup(name('EmbeddedFiles')))] : [];
  const own = catalog.lookup(name('AF'));
  const associated = new Set(own instanceof PDFArray ? own.asArray().map((_, index) => own.lookup(index)) : [own]);

  const files: Attached[] = [];
  const known = new Map<PDFRawStream, Attached[]>();
  for (const [key, spec] of [...listed, ...[...associated].map((spec) => [undefined, spec] as const)]) {
    if (!(spec instanceof PDFDict)) continue;
    const streams = spec.lookup(name('EF'));
    const stream = streams instanceof PDFDict && SYSTEMS.map((system) => streams.lookup(system)).find((file) => file instanceof PDFRawStream);
    // It may only say where the file is, or what it leads to is lost.
    if (!stream || locked.has(stream)) continue;
    const params = stream.dict.lookup(name('Params'));
    const file: Attached = {
      name: [...SYSTEMS.map((system) => textIn(spec.lookup(system))), key].map(withoutFolder).find(Boolean) ?? 'unnamed',
      about: entriesOf(spec, 'Desc', 'AFRelationship'),
      contents: fileIn(stream),
      packing: {
        ...entriesOf(stream.dict, 'Subtype', 'Filter', 'DecodeParms'),
        ...(params instanceof PDFDict && { Params: entriesOf(params, 'Size', 'CreationDate', 'ModDate', 'CheckSum') }),
      },
      isAssociated: associated.has(spec),
    };
    // Both lists may lead to one file, each in words of its own.
    const others = known.get(stream) ?? [];
    const same = others.find((other) => other.name === file.name);
    if (same) {
      same.about = { ...file.about, ...same.about };
      same.isAssociated ||= file.isAssociated;
    } else {
      files.push(file);
      known.set(stream, [...others, file]);
    }
  }
  return files;
}

/**
 * The files in it that are still locked, also those with a mark on a page. A PDF may lock nothing but these: it opens without a
 * password, and nobody is asked for theirs. They can stay where they are, since the lock is in the document as well, as long
 * as nobody changes a byte of them. In another one they are of no use.
 */
export function lockedFiles({ context }: PDFDocument): ReadonlySet<PDFObject> {
  const found = new Set<PDFObject>();
  const open = context.trailerInfo.Encrypt ? context.enumerateIndirectObjects().map(([, object]) => object) : [];
  while (open.length > 0) {
    const object = open.pop()!;
    // It does not have to say what it is.
    if (object instanceof PDFRawStream && object.dict.lookup(name('Type')) === name('EmbeddedFile')) found.add(object);
    const files = object instanceof PDFDict ? object.lookup(name('EF')) : undefined;
    if (files instanceof PDFDict) for (const system of files.keys()) if (files.lookup(system) instanceof PDFRawStream) found.add(files.lookup(system)!);
    open.push(...partsOf(object).filter((part) => !(part instanceof PDFRef)));
  }
  return found;
}

/**
 * Whether the document itself is attached to this one, and only certain people or programs can open it (ISO 32000-2, 7.6.7).
 * The rights management of Microsoft makes such files.
 */
export const isWrapper = (doc: PDFDocument): boolean => attachedTo(doc).some(({ about }) => about.AFRelationship === name('EncryptedPayload'));

const withoutFolder = (path: string | undefined) => path?.split(/[\\/]/).at(-1);

/** Some entries of a dictionary, as far as they are nothing but names, numbers and texts, and lead to nothing else. */
function entriesOf(dict: PDFDict, ...keys: string[]): Entries {
  return Object.fromEntries(keys.flatMap((key) => {
    const value = plain(dict.lookup(name(key)));
    return value === undefined ? [] : [[key, value]];
  }));
}

/** A file may be packed several times over, each time with settings of its own, so there are lists of dictionaries among these. Nothing is any deeper. */
function plain(value: PDFObject | undefined, depth = 0): Entries[string] {
  if (value instanceof PDFArray && depth < 3) return value.asArray().map((_, index) => plain(value.lookup(index), depth + 1));
  if (value instanceof PDFDict && depth < 3) return Object.fromEntries(value.keys().map((key) => [key.decodeText(), plain(value.lookup(key), depth + 1)]));
  return [PDFName, PDFNumber, PDFBool, PDFString, PDFHexString].some((kind) => value instanceof kind) ? value : undefined;
}

/**
 * Attaches these files to a document that has none yet, for every reader to list. Of several that are called the same, the
 * first keeps its name, because programs that read invoices look for exactly that one, and the others get a number. A file
 * that comes twice with the same bytes is there once.
 */
export function attach({ catalog, context }: PDFDocument, files: Attached[]): void {
  const howPacked = ({ packing: { Filter = null, DecodeParms = null } }: Attached) => String(context.obj([Filter, DecodeParms]));
  const isSame = (one: Attached, other: Attached) => one.name === other.name && one.contents.length === other.contents.length
    && areSame(one.contents, other.contents) && howPacked(one) === howPacked(other);
  const kept: Attached[] = [];
  for (const file of files) {
    const same = kept.find((other) => isSame(file, other));
    if (same) same.isAssociated ||= file.isAssociated;
    else kept.push({ ...file });
  }
  if (kept.length === 0) return;

  const names = uniqueNames(kept.map((file) => file.name));
  const refs = kept.map(({ about, contents, packing }, index) => {
    const stream = context.register(context.stream(contents, { Type: 'EmbeddedFile', ...packing }));
    const unique = written(names[index]!);
    return context.register(context.obj({ Type: 'Filespec', F: unique, UF: unique, EF: { F: stream, UF: stream }, ...about }));
  });
  // Readers may look a name up by halves, so they have to be in order.
  const sorted = names.map((unique, index) => [unique, refs[index]!] as const).sort(([one], [other]) => (one < other ? -1 : 1));
  catalog.set(name('Names'), context.obj({ EmbeddedFiles: { Names: sorted.flatMap(([unique, ref]) => [PDFHexString.fromText(unique), ref]) } }));
  const associated = refs.filter((_, index) => kept[index]!.isAssociated);
  if (associated.length > 0) catalog.set(name('AF'), context.obj(associated));
}

/** In plain letters if there are no others in it. Not every program that looks for the data of an invoice reads the other way of writing. */
const written = (text: string) => (/^[ -~]*$/.test(text) ? PDFString.of(text.replace(/[\\()]/g, '\\$&')) : PDFHexString.fromText(text));
