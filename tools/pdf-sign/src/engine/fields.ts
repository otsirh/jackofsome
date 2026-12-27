import {
  AcroButtonFlags, AcroTextFlags, PDFArray, PDFDict, PDFHexString, PDFInvalidObject, PDFName, PDFPageLeaf, PDFPageTree, PDFRawStream,
  PDFRef,
  type PDFDocument, type PDFObject,
} from '@cantoo/pdf-lib';
import { unpacked } from '@jackofsome/pdf/content';
import { count, entry, inherited, numbers, sizeOf, text, upFrom } from './entries.ts';
import { MASK } from './text.ts';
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
}

const KIDS = PDFName.of('Kids');
const PARENT = PDFName.of('Parent');
const NAME = PDFName.of('T');
const FORM = PDFName.of('AcroForm');

/**
 * Matches the fields the reader showed with the fields of the file.
 *
 * A widget is matched by the object it is, not by its name: the two libraries
 * build and decode names differently. Other fields of the same name hold the
 * same value, so they are matched too.
 *
 * pdf-lib's own fields are not used. It gives up on the whole form at the
 * first entry that leads nowhere or is not what it should be, and files do
 * have those; readers skip them, and so does this.
 */
export function findFields(doc: PDFDocument, shown: Widget[]): FoundFields {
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
  const named = new Map<string, FormField[]>();
  for (const field of all) {
    const name = fullName(field.dict);
    named.set(name, [...(named.get(name) ?? []), field]);
  }
  // As on the screen: one that is marked is enough for all the places of that name.
  for (const fields of named.values()) {
    const texts = fields.filter(({ kind }) => kind === 'text');
    const isPassword = texts.some(({ parts }) => parts.some((part) => flagsOf(part) & AcroTextFlags.Password));
    for (const field of texts) field.isPassword = isPassword;
  }
  const holders = new Map<string, Set<FormField>>();
  for (const widget of shown) {
    const isAlike = ({ kind }: FormField) => kind === (widget.kind === 'checkbox' || widget.kind === 'radio' ? 'button' : widget.kind);
    let fields = holders.get(widget.field);
    if (!fields) holders.set(widget.field, (fields = new Set(named.get(widget.field)?.filter(isAlike))));
    const dict = widgetDict(doc, widget);
    const owner = dict && owners.get(dict);
    if (owner && isAlike(owner)) fields.add(owner);
  }
  return { all, holders };
}

/** The object a widget is. The reader's id for it is the object's number. */
export const widgetDict = (doc: PDFDocument, widget: Widget): PDFDict | undefined => partOf(doc, widgetRef(widget));

/** An object that can be a part of a form. Pages have parents and kids as well, but they are none, even if a field lists one. */
function partOf(doc: PDFDocument, ref: PDFObject | undefined): PDFDict | undefined {
  const object = doc.context.lookup(ref);
  return object instanceof PDFDict && !isPage(object) ? object : undefined;
}

/** What has a kind, a name or a place on a page is no page, even if it says to be one. */
const isPage = (object: PDFObject | undefined): boolean =>
  (object instanceof PDFPageLeaf || object instanceof PDFPageTree) && !['FT', 'T', 'Rect'].some((key) => object.has(PDFName.of(key)));

function widgetRef(widget: Widget): PDFRef | undefined {
  const reference = /^(\d+)R(\d*)$/.exec(widget.id);
  return reference ? PDFRef.of(Number(reference[1]), Number(reference[2] || 0)) : undefined;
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
  const texts = values.flatMap((one) => {
    if (one instanceof PDFName) return one.decodeText();
    // A long text can be a stream, which pdf.js does not read.
    return (one instanceof PDFRawStream ? text(PDFHexString.fromBytes(unpacked(one))) : text(one)) ?? [];
  });
  return isPassword && texts.some(Boolean) ? [MASK] : texts;
}

/** What there is to choose from. An option can have a value of its own, apart from what is shown for it. */
export function optionsOf(place: PDFDict): { value: string; label: string }[] {
  const list = inherited(place, 'Opt');
  if (!(list instanceof PDFArray)) return [];
  return list.asArray().map((_, index) => {
    const option = list.lookup(index);
    const [value, label] = option instanceof PDFArray ? [text(option.lookup(0)), text(option.lookup(1))] : [text(option), text(option)];
    return { value: value ?? label ?? '', label: label ?? value ?? '' };
  });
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

/** A field's name as readers build it: its own and its parents', joined by dots. Levels without a name are left out. */
function fullName(dict: PDFDict): string {
  const names: string[] = [];
  for (const node of upFrom(dict)) {
    // One that is no text still counts, but there is nothing to read in it.
    if (hasName(node)) names.unshift(text(node.lookup(NAME)) ?? '');
  }
  return names.join('.');
}
