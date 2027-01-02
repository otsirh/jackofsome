import {
  AcroButtonFlags, AcroTextFlags, PDFArray, PDFDict, PDFHexString, PDFInvalidObject, PDFName, PDFNumber, PDFPageLeaf, PDFPageTree,
  PDFRawStream, PDFRef,
  type PDFDocument, type PDFObject,
} from '@cantoo/pdf-lib';
import { Commands, unpacked } from '@jackofsome/pdf/content';
import { FreeNames } from '@jackofsome/pdf/names';
import { refIn } from '@jackofsome/pdf/write';
import { colorOf, count, entry, inherited, numbers, sizeOf, text, upFrom, worded } from './entries.ts';
import { isComb, MASK } from './text.ts';
import type { Widget } from './types.ts';

/** A field of the file, the way readers see it. */
export interface FormField {
  /** Undefined if it is nothing that can be filled in. */
  kind: 'text' | 'choice' | 'button' | undefined;
  /** The object with its name. This is where its value belongs. */
  dict: PDFDict;
  /** All the objects it is made of, with that one. */
  parts: PDFDict[];
  /** The parts that are places on a page. */
  widgets: PDFDict[];
  /** Whether it is a text that nobody is to see. */
  isPassword: boolean;
}

export interface FoundFields {
  /** Every field of the form that can be filled in. */
  all: FormField[];
  /** For the value of each field the reader showed, the fields of the file that hold it. */
  holders: Map<string, Set<FormField>>;
  /** Every name in the form, also of what only has fields below it. */
  names: Set<string>;
}

const KIDS = PDFName.of('Kids');
const PARENT = PDFName.of('Parent');
const NAME = PDFName.of('T');
const FORM = PDFName.of('AcroForm');

/**
 * Matches the fields the reader showed with the fields of the file.
 *
 * A widget is matched by the object it is, not by its name: the two libraries
 * build and decode names differently, and every copy of a form in the file has
 * the same names. What takes its name from the same object is the same field,
 * so that is matched too.
 *
 * pdf-lib's own fields are not used. It gives up on the whole form at the
 * first entry that leads nowhere or is not what it should be, and files do
 * have those; readers skip them, and so does this.
 *
 * `shown` are those that are asked for, and `onScreen` all that the screen has.
 */
export function findFields(doc: PDFDocument, shown: Widget[], onScreen: Widget[]): FoundFields {
  if (!(doc.catalog.lookup(FORM) instanceof PDFDict)) doc.catalog.delete(FORM);
  const listed = doc.getForm().acroForm.normalizedEntries().Fields;

  // A reader shows every widget that is on a page, in the form's list or not.
  // What was typed into one that is not would be dropped without a word.
  const reached = walk(doc, listed.asArray());
  for (const widget of shown) {
    const ref = widgetRef(widget);
    const dict = partOf(doc, ref);
    if (ref && dict && !reached.has(dict)) adopt(listed, reached, ref, dict);
  }
  // The others are fields too, but it is not for us to put them in the list.
  const widgets = doc.context.enumerateIndirectObjects().filter(([, object]) => entry(object, 'Subtype') === PDFName.of('Widget'));
  const owners = walk(doc, [...listed.asArray(), ...widgets.map(([ref]) => ref)]);

  const all = [...new Set(owners.values())].filter(({ kind, widgets }) => kind && widgets.length > 0);
  // As on the screen: one that is marked is enough for all the places of that name. But the screen knows only those that are on
  // a page. So what it shows as a text stays one, and the marks in the file count for what it does not show at all.
  const isMarked = new Map<string, boolean>();
  for (const widget of onScreen) {
    const dict = widget.kind === 'password' || (widget.kind === 'text' && !widget.options) ? widgetDict(doc, widget) : undefined;
    if (dict) isMarked.set(fullName(dict), widget.kind === 'password' || isMarked.get(fullName(dict)) === true);
  }
  for (const [name, fields] of groupedBy(all, fullName)) {
    const texts = fields.filter(({ kind }) => kind === 'text');
    const isPassword = isMarked.get(name) ?? texts.some(({ widgets }) => widgets.some((widget) => flagsOf(widget) & AcroTextFlags.Password));
    for (const field of texts) field.isPassword = isPassword;
  }
  const sharing = groupedBy(all, namedObject);
  const holders = new Map<string, Set<FormField>>();
  for (const widget of shown) {
    const alike = widget.kind === 'checkbox' || widget.kind === 'radio' ? 'button' : widget.kind === 'text' && widget.options ? 'choice' : widget.kind;
    const isAlike = ({ kind }: FormField) => kind === alike;
    const fields = holders.get(widget.field) ?? new Set();
    holders.set(widget.field, fields);
    const dict = widgetDict(doc, widget);
    const owner = dict && owners.get(dict);
    if (!owner || fields.has(owner)) continue;
    for (const field of sharing.get(namedObject(owner.dict)) ?? []) if (isAlike(field)) fields.add(field);
  }
  return { all, holders, names: new Set(Array.from(new Set(owners.values()), ({ dict }) => fullName(dict))) };
}

function groupedBy<Key>(fields: FormField[], keyOf: (dict: PDFDict) => Key): Map<Key, FormField[]> {
  const groups = new Map<Key, FormField[]>();
  for (const field of fields) {
    const key = keyOf(field.dict);
    const group = groups.get(key);
    if (group) group.push(field);
    else groups.set(key, [field]);
  }
  return groups;
}

/**
 * Sees to it that no field that was filled in has the name of another one. Other programs take all fields of a name for one, and
 * whoever goes on with the file there would overwrite one with the other. The first on the pages keeps the name.
 */
export function nameApart(doc: PDFDocument, shown: Widget[], { all, holders, names }: FoundFields): void {
  const filled = new Set([...holders.values()].flatMap((fields) => Array.from(fields, ({ dict }) => fullName(dict))));
  const keys = new Map(shown.map((widget) => [widgetDict(doc, widget), widget.field]));
  const free = new FreeNames(names);
  const keepers = new Map<string, string | PDFDict>();
  const given = new Map<string | PDFDict, string>();
  const met = new Set<PDFDict>();
  const renamed = new Set<PDFDict>();
  const secrets = groupedBy(all.filter(({ isPassword }) => isPassword), fullName);
  const split = new Set<string>();
  for (const place of [...keys.keys(), ...all.flatMap(({ widgets }) => widgets)]) {
    const object = place && namedObject(place);
    if (!object || met.has(object)) continue;
    met.add(object);
    const name = fullName(object);
    // Of a round button that nobody sees it cannot be told to which others it belongs.
    if (!filled.has(name) || (!keys.has(place) && flagsOf(place) & AcroButtonFlags.Radio)) continue;
    const field = keys.get(place) ?? object;
    if (!keepers.has(name)) keepers.set(name, field);
    if (keepers.get(name) === field) continue;
    const own = given.get(field) ?? free.take(name);
    given.set(field, own);
    // The object itself has only the last part of the name, and the number goes to its end.
    object.set(NAME, PDFHexString.fromText(`${text(object.lookup(NAME)) ?? ''}${own.slice(name.length)}`));
    renamed.add(object);
    split.add(name);
  }
  // One that is for a password was enough for all of its name. Now that each has its own, each has to say so.
  for (const { dict, widgets } of [...split].flatMap((name) => secrets.get(name) ?? [])) {
    for (const part of [dict, ...widgets]) {
      const flags = flagsOf(part);
      if (!(flags & AcroTextFlags.Password)) part.set(PDFName.of('Ff'), PDFNumber.of(flags | AcroTextFlags.Password));
    }
  }
  // Scripts go by names too. One of the second copy would add up the numbers of the first, so it is not to run any more.
  const order = entry(doc.catalog.lookup(FORM), 'CO');
  if (!(order instanceof PDFArray)) return;
  for (let index = order.size() - 1; index >= 0; index--) {
    const dict = partOf(doc, order.get(index));
    if (dict && renamed.has(namedObject(dict))) order.remove(index);
  }
}

/** The object a widget is. The reader's id for it is the object's number. */
export const widgetDict = (doc: PDFDocument, widget: Pick<Widget, 'id'>): PDFDict | undefined => partOf(doc, widgetRef(widget));

/** An object that can be a part of a form. Pages have parents and kids as well, but they are none, even if a field lists one. */
function partOf(doc: PDFDocument, ref: PDFObject | undefined): PDFDict | undefined {
  const object = doc.context.lookup(ref);
  return object instanceof PDFDict && !isPage(object) ? object : undefined;
}

/** What has a kind, a name or a place on a page is no page, even if it says to be one. */
const isPage = (object: PDFObject | undefined): boolean =>
  (object instanceof PDFPageLeaf || object instanceof PDFPageTree) && !['FT', 'T', 'Rect'].some((key) => object.has(PDFName.of(key)));

function widgetRef(widget: Pick<Widget, 'id'>): PDFRef | undefined {
  const reference = /^(\d+)R(\d*)$/.exec(widget.id);
  return reference ? PDFRef.of(Number(reference[1]), Number(reference[2] || 0)) : undefined;
}

/** What pdf.js calls this place in a file that was written from the document. */
export function idIn(file: Uint8Array, widget: Pick<Widget, 'id'>): string {
  const ref = widgetRef(widget);
  if (!ref) return widget.id;
  const { num, gen } = refIn(file, { num: ref.objectNumber, gen: ref.generationNumber });
  return `${num}R${gen || ''}`;
}

/** Has every place say which field it belongs to. It may leave that out where the field lists it. */
export function mendPlaces(doc: PDFDocument): void {
  const listed = entry(entry(doc.catalog, 'AcroForm'), 'Fields');
  if (listed instanceof PDFArray) walk(doc, listed.asArray());
}

/** The field that each object belongs to, for all that these lead to. */
function walk(doc: PDFDocument, from: PDFObject[]): Map<PDFDict, FormField> {
  const owners = new Map<PDFDict, FormField>();
  const visit = (refs: PDFObject[], above?: FormField, parent?: PDFRef) => {
    for (const ref of refs) {
      const dict = partOf(doc, ref);
      if (!(ref instanceof PDFRef) || !dict || owners.has(dict)) continue;
      mendParents(dict);
      // What names no parent belongs to the one that lists it.
      if (parent && !dict.has(PARENT)) {
        dict.set(PARENT, parent);
        mendParents(dict);
      }
      // What has a name is a field of its own. What has none is a part of the field above it, unless that only holds others.
      const field: FormField = above?.kind && !hasName(dict) ? above : { kind: kindOf(dict), dict, parts: [], widgets: [], isPassword: false };
      owners.set(dict, field);
      field.parts.push(dict);
      const kids = entry(dict, 'Kids');
      const below = kids instanceof PDFArray ? kids.asArray().filter((kid) => partOf(doc, kid)) : [];
      if (sizeOf(dict) || below.length === 0) field.widgets.push(dict);
      visit(below, field, ref);
    }
  };
  visit(from);
  return owners;
}

/** What the form says about a field with a single bit each, such as that it is a round button. */
export const flagsOf = (dict: PDFDict): number => count(inherited(dict, 'Ff'));

export function kindOf(dict: PDFDict): FormField['kind'] {
  switch (inherited(dict, 'FT')) {
    case PDFName.of('Tx'): return 'text';
    case PDFName.of('Ch'): return 'choice';
    case PDFName.of('Btn'): return flagsOf(dict) & AcroButtonFlags.PushButton ? undefined : 'button';
    default: return undefined;
  }
}

/** So many cells a field of this width has, each for one letter. It is 0 for one that has none. */
export function cellsOf(dict: PDFDict, width: number): number {
  const limit = count(inherited(dict, 'MaxLen'));
  const { Comb, Multiline, Password, FileSelect } = AcroTextFlags;
  const isAsked = kindOf(dict) === 'text' && (flagsOf(dict) & (Comb | Multiline | Password | FileSelect)) === Comb;
  return isComb(isAsked, limit, width) ? limit : 0;
}

/**
 * Tells of a field or a note whether it is a field for a password. As on the screen, one that is marked is enough for all of its
 * name. It goes by the names, because a page that the file lists twice may have got fields of its own by now.
 */
export function secretsIn(doc: PDFDocument, shown: Widget[]): (note: PDFDict) => boolean {
  const marked = shown.flatMap((widget) => (widget.kind === 'password' ? widgetDict(doc, widget) ?? [] : []));
  const names = new Set(marked.map(fullName));
  return (note) => kindOf(note) === 'text' && ((flagsOf(note) & AcroTextFlags.Password) !== 0 || names.has(fullName(note)));
}

/** What a field that nobody changed holds, the way one of its places shows it: a text, or any number of options. */
export function valueIn({ kind, isPassword }: Pick<FormField, 'kind' | 'isPassword'>, place: PDFDict): string[] {
  const value = inherited(place, 'V', 'DV');
  const listed = kind === 'choice' ? entry(place, 'I') : undefined;
  if (listed instanceof PDFArray && listed.size() > 0) {
    const options = optionsOf(place);
    return numbers(listed).flatMap((index) => options[index]?.value ?? []);
  }
  const values = kind === 'choice' && value instanceof PDFArray ? value.asArray().map((_, index) => value.lookup(index)) : [value];
  // A long text can be a stream, which pdf.js does not read.
  const texts = values.flatMap((one) => (one instanceof PDFRawStream ? text(PDFHexString.fromBytes(unpacked(one))) : worded(one)) ?? []);
  return isPassword && texts.some(Boolean) ? [MASK] : texts;
}

/** What there is to choose from. An option can have a value of its own, apart from what is shown for it. */
export function optionsOf(place: PDFDict): { value: string; label: string }[] {
  const list = inherited(place, 'Opt');
  if (!(list instanceof PDFArray)) return [];
  return list.asArray().map((_, index) => {
    const option = list.lookup(index);
    const [value, label] = (option instanceof PDFArray ? [option.lookup(0), option.lookup(1)] : [option, option]).map(worded);
    return { value: value ?? label ?? '', label: label ?? value ?? '' };
  });
}

/**
 * A text that is too long for its field gets smaller letters, and the field says so to those who draw it anew. What the form had
 * asked for is kept here, next to the size that was given instead of it. Otherwise the next text that somebody writes into the
 * saved file would begin with those small letters. By the standard, names with these two letters are free for use.
 */
export const ASKED = 'XXAskedSize';

/** Color operators, by the number of components they take. */
const COLORS = new Map([['g', 1], ['rg', 3], ['k', 4]]);

/**
 * The color and the size that the file asks for, in drawing commands such as `/Helv 12 Tf 0 0 1 rg`. The size is 0 if it leaves
 * that open.
 */
export function styleOf(form: PDFDict, place: PDFDict): { color: number[]; size: number } {
  const own = inherited(place, 'DA');
  const commands = new Commands(new TextEncoder().encode(text(own === undefined || text(own) === '' ? entry(form, 'DA') : own)));
  const { numbers: taken } = commands;
  let color = [0];
  let size = 0;
  let kept = 0;
  for (let command = commands.next(); command; command = commands.next()) {
    // What comes after a q is over with its Q, and is not about the text.
    if (command === 'q') kept++;
    if (command === 'Q') kept = Math.max(0, kept - 1);
    if (kept > 0) continue;
    if (command === 'Tf' && taken.at(-1)! > 0) size = taken.at(-1)!;
    const components = COLORS.get(command);
    if (components && taken.length >= components) color = colorOf(taken.slice(-components));
  }
  const [asked, given] = numbers(entry(place, ASKED));
  // Another program may have given it another size since.
  const isOurs = asked !== undefined && given !== undefined && Math.abs(given - size) < 0.001;
  return { color, size: isOurs ? asked : size };
}

/** The drawings of a box, by the name of the state that each is for. */
export function drawnStates(box: PDFDict): PDFDict | undefined {
  const normal = entry(entry(box, 'AP'), 'N');
  return normal instanceof PDFDict ? normal : undefined;
}

/**
 * A parent that is not there is no parent, and neither is one that leads back
 * to its own child, or is the page. Readers stop at all of them. One that
 * cannot be read here stays: another reader may understand it.
 */
function mendParents(dict: PDFDict): void {
  const chain = new Set<PDFDict>();
  for (let node = dict; ;) {
    chain.add(node);
    const parent = node.lookup(PARENT);
    if (parent instanceof PDFInvalidObject) return;
    if (!(parent instanceof PDFDict) || chain.has(parent) || isPage(parent)) {
      node.delete(PARENT);
      return;
    }
    node = parent;
  }
}

/**
 * Links a widget the form does not lead to back into it: into the kids of the
 * parents it names, and the topmost of those into the form's own list.
 */
function adopt(listed: PDFArray, reached: ReadonlyMap<PDFDict, FormField>, ref: PDFRef, dict: PDFDict): void {
  mendParents(dict);
  while (!reached.has(dict)) {
    const parentRef = dict.get(PARENT);
    const parent = dict.lookup(PARENT);
    if (parent instanceof PDFInvalidObject) return;
    if (!(parentRef instanceof PDFRef) || !(parent instanceof PDFDict)) {
      if (listed.indexOf(ref) === undefined) listed.push(ref);
      return;
    }
    const kids = parent.lookup(KIDS);
    if (!(kids instanceof PDFArray)) parent.set(KIDS, parent.context.obj([ref]));
    else if (kids.indexOf(ref) === undefined) kids.push(ref);
    ref = parentRef;
    dict = parent;
  }
}

const hasName = (dict: PDFDict): boolean => dict.lookup(NAME) !== undefined;

/** The object that gives a field its name: itself, or the nearest one above it that has any. Two of these are two fields. */
export function namedObject(dict: PDFDict): PDFDict {
  for (const node of upFrom(dict)) if (hasName(node)) return node;
  return dict;
}

/** A field's name as readers build it: its own and its parents', joined by dots. Levels without a name are left out. */
function fullName(dict: PDFDict): string {
  const names: string[] = [];
  for (const node of upFrom(dict)) {
    // One that is no text still counts, but there is nothing to read in it.
    if (hasName(node)) names.unshift(text(node.lookup(NAME)) ?? '');
  }
  return names.join('.');
}
