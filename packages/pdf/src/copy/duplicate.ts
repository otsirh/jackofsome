import { AcroButtonFlags, PDFArray, PDFDict, PDFName, PDFNumber, PDFPage, PDFRef, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { isPage } from './drawn.ts';

const name = PDFName.of;
const PARENT = name('Parent');

/** Of a note that was made here for a second page: the one that it is like. */
const originals = new WeakMap<PDFDict, PDFDict>();
export const originalOf = (note: PDFDict): PDFDict => originals.get(note) ?? note;

/**
 * The same page once more, for a file that lists one page in several places. The two share what is heavy,
 * the content with its fonts and pictures, and nothing that changes with what is done to one of them. The
 * new page names the same parent as the old one, and nothing lists it yet.
 */
export function duplicate(page: PDFPage): PDFPage {
  const { doc, node } = page;
  const { context } = doc;
  const leaf = node.clone();
  const copy = PDFPage.of(leaf, context.register(leaf), doc);
  // The articles and the structure for screen readers go on leading to the old page.
  for (const key of ['B', 'StructParents']) leaf.delete(name(key));

  // These lists get longer when something is drawn on a page: the one of its parts, and those of what they use.
  const contents = listIn(node, 'Contents');
  if (contents) leaf.set(name('Contents'), contents.clone());
  const resources = context.lookup(node.getInheritableAttribute(name('Resources')));
  if (resources instanceof PDFDict) {
    const own = resources.clone();
    for (const key of ['Font', 'XObject', 'ExtGState'].map(name)) {
      const list = own.lookup(key);
      if (list instanceof PDFDict) own.set(key, list.clone());
    }
    leaf.set(name('Resources'), own);
  }

  const annotations = listIn(node, 'Annots');
  if (annotations) leaf.set(name('Annots'), context.obj(duplicateAnnotations(annotations, copy)));
  return copy;
}

/** An annotation may be on one page only, so the new page gets its own. */
function duplicateAnnotations(annotations: PDFArray, { doc, ref: page }: PDFPage): PDFRef[] {
  const { context } = doc;
  const copies = new Map<PDFObject | undefined, PDFRef>();
  for (const entry of new Set(annotations.asArray())) {
    const annotation = context.lookup(entry);
    if (!(annotation instanceof PDFDict)) continue;
    const isWidget = entry instanceof PDFRef && annotation.lookup(name('Subtype')) === name('Widget');
    const field = isWidget ? fieldAbove(doc, entry, annotation) : undefined;
    const own = annotation.clone();
    originals.set(own, annotation);
    own.delete(name('StructParent'));
    own.set(name('P'), page);
    const ref = context.register(own);
    copies.set(entry, ref);
    if (field) addWidget(field, entry, ref);
  }
  // A note, its window and the answers to it lead to one another.
  for (const ref of copies.values()) {
    const own = context.lookup(ref, PDFDict);
    for (const key of ['Popup', 'Parent', 'IRT'].map(name)) {
      const other = copies.get(own.get(key));
      if (other) own.set(key, other);
    }
  }
  return [...copies.values()];
}

// ---------------------------------------------------------------- form fields

/** What a field says about itself, and not about how it is shown on a page. */
const HINT = name('TU');
const OF_FIELD = ['FT', 'Parent', 'Kids', 'T', 'TU', 'TM', 'Ff', 'V', 'DV', 'DA', 'Q', 'DS', 'RV', 'Opt', 'MaxLen', 'TI', 'I', 'Lock', 'SV'].map(name);

/**
 * The field that a widget belongs to. A field that is shown once is mostly written as one object with its
 * widget. It cannot stay so when it gets another one, and then a new object above the widget becomes the field.
 */
function fieldAbove(doc: PDFDocument, ref: PDFRef, widget: PDFDict): PDFDict {
  const parent = widget.lookup(PARENT);
  if (parent instanceof PDFDict && !widget.has(name('T'))) return parent;

  const { context } = doc;
  const field = context.obj({});
  const above = context.register(field);
  for (const key of OF_FIELD) {
    const value = widget.get(key);
    if (value) field.set(key, value);
    // By the standard the hint is in the field. But pdf.js looks for it only where the field is on a page.
    if (key !== HINT) widget.delete(key);
  }
  // These may belong to the one or to the other. Each of the two passes over what does not concern it.
  const actions = widget.get(name('AA'));
  if (actions) field.set(name('AA'), actions);

  // Some programs give such an object more widgets, and leave it the field and one of them at the same time.
  const kids = new Set([...(listIn(field, 'Kids')?.asArray() ?? []), ref]);
  field.set(name('Kids'), context.obj([...kids]));
  for (const kid of kids) {
    const dict = context.lookup(kid);
    // Pages have a parent too, and would be lost without it. Now and then a field lists one all the same.
    if (dict instanceof PDFDict && !isPage(dict)) dict.set(PARENT, above);
  }

  const form = doc.catalog.lookup(name('AcroForm'));
  for (const list of [listIn(parent, 'Kids'), listIn(form, 'Fields'), listIn(form, 'CO')]) {
    const index = list?.indexOf(ref);
    if (index !== undefined) list!.set(index, above);
  }
  return field;
}

/**
 * Adds a widget to a field, for it to be like another one that the field has. Readers show the same in all
 * the widgets of a field, so what is filled in on one of the pages is on the other as well, as it was while
 * they were one page.
 */
function addWidget(field: PDFDict, like: PDFObject, added: PDFRef): void {
  const kids = listIn(field, 'Kids');
  const index = kids?.indexOf(like);
  if (!kids || index === undefined) return;
  if (inherited(field, 'FT') === name('Btn')) {
    // What each button stands for may be in a list, at the place that the button has among the others.
    const values = listIn(field, 'Opt');
    if (values?.size() === kids.size()) field.set(name('Opt'), field.context.obj([...values.asArray(), values.get(index)]));
    // Checkboxes that stand for the same go on and off together. Radio buttons do so only if the field asks for it.
    const flags = inherited(field, 'Ff');
    if (flags instanceof PDFNumber && flags.asNumber() & AcroButtonFlags.Radio) {
      field.set(name('Ff'), PDFNumber.of(flags.asNumber() | AcroButtonFlags.RadiosInUnison));
    }
  }
  kids.push(added);
}

/** What a field says, or one of those above it. */
export function inherited(field: PDFDict, key: string): PDFObject | undefined {
  let dict: PDFObject | undefined = field;
  for (let level = 0; dict instanceof PDFDict && level < 50; level++) {
    const value = dict.lookup(name(key));
    if (value) return value;
    dict = dict.lookup(PARENT);
  }
  return undefined;
}

/** The list that something has under this name. Files have other things there too, or nothing. */
function listIn(owner: PDFObject | undefined, key: string): PDFArray | undefined {
  const list = owner instanceof PDFDict ? owner.lookup(name(key)) : undefined;
  return list instanceof PDFArray ? list : undefined;
}
