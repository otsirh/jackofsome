import {
  createPDFAcroField, PDFAcroCheckBox, PDFAcroComboBox, PDFAcroListBox, PDFAcroNonTerminal, PDFAcroRadioButton,
  PDFAcroText, PDFArray, PDFCheckBox, PDFDict, PDFDropdown, PDFHexString, PDFName, PDFOptionList, PDFRadioGroup,
  PDFRef, PDFString, PDFTextField,
  type PDFAcroField, type PDFDocument, type PDFObject,
} from '@cantoo/pdf-lib';
import type { Widget } from './types.ts';

/** The kinds of field that can be filled in. */
export type FormField = PDFTextField | PDFDropdown | PDFOptionList | PDFCheckBox | PDFRadioGroup;

export interface FoundFields {
  /** Every field of the form that can be filled in. */
  all: FormField[];
  /** For each field name the reader showed, the fields of the file that hold it. */
  holders: Map<string, Set<FormField>>;
}

const KIDS = PDFName.of('Kids');
const PARENT = PDFName.of('Parent');
const NAME = PDFName.of('T');
const LIMIT = PDFName.of('MaxLen');
const INHERITED = [PDFName.of('DA'), PDFName.of('Q'), LIMIT];

/**
 * Matches the fields the reader showed with the fields of the file.
 *
 * A widget is matched by the object it is, not by its name: the two libraries
 * build and decode names differently. Other fields of the same name hold the
 * same value, so they are matched too.
 *
 * pdf-lib's own list of fields is not used. It gives up on the whole form at
 * the first entry that leads nowhere or has no type, and files do have those;
 * readers skip them, and so does this.
 */
export function findFields(doc: PDFDocument, shown: Widget[]): FoundFields {
  const listed = doc.getForm().acroForm.normalizedEntries().Fields;
  let form = walk(doc, listed);

  // A reader shows every widget that is on a page, in the form's list or not.
  // What was typed into one that is not would be dropped without a word.
  let adopted = false;
  for (const widget of shown) {
    const ref = widgetRef(widget);
    const dict = doc.context.lookup(ref);
    if (!ref || !(dict instanceof PDFDict) || form.owners.has(dict) || form.reached.has(dict)) continue;
    adopt(listed, form.reached, ref, dict);
    adopted = true;
  }
  if (adopted) form = walk(doc, listed);

  const named = new Map<string, FormField[]>();
  for (const field of form.all) {
    const name = fullName(field);
    named.set(name, [...(named.get(name) ?? []), field]);
  }
  const holders = new Map<string, Set<FormField>>();
  for (const widget of shown) {
    let fields = holders.get(widget.field);
    if (!fields) holders.set(widget.field, (fields = new Set(named.get(widget.field))));
    const dict = widgetDict(doc, widget);
    const owner = dict && form.owners.get(dict);
    if (owner) fields.add(owner);
  }
  return { all: form.all, holders };
}

/** The object a widget is. The reader's id for it is the object's number. */
export function widgetDict(doc: PDFDocument, widget: Widget): PDFDict | undefined {
  const dict = doc.context.lookup(widgetRef(widget));
  return dict instanceof PDFDict ? dict : undefined;
}

function widgetRef(widget: Widget): PDFRef | undefined {
  const reference = /^(\d+)R(\d*)$/.exec(widget.id);
  return reference ? PDFRef.of(Number(reference[1]), Number(reference[2] || 0)) : undefined;
}

/**
 * A field may leave its text style and its length limit to a parent, and the
 * style to the form as a whole. pdf-lib reads them from the field alone, so
 * before it draws a field they are written down there.
 */
export function settleInherited(field: FormField): void {
  const { dict } = field.acroField;
  const form = field.doc.getForm().acroForm.dict;
  for (const key of INHERITED) {
    if (dict.has(key)) continue;
    const value = field.acroField.getInheritableAttribute(key) ?? (key === LIMIT ? undefined : form.get(key));
    if (value) dict.set(key, value);
  }
}

interface Walked {
  all: FormField[];
  /** The field each widget belongs to. */
  owners: Map<PDFDict, FormField>;
  /** Every object the form's list leads to. */
  reached: Set<PDFDict>;
}

function walk(doc: PDFDocument, listed: PDFArray): Walked {
  const all: FormField[] = [];
  const owners = new Map<PDFDict, FormField>();
  const reached = new Set<PDFDict>();

  const visit = (refs: PDFObject[]) => {
    for (const ref of refs) {
      const dict = doc.context.lookup(ref);
      if (!(ref instanceof PDFRef) || !(dict instanceof PDFDict) || reached.has(dict)) continue;
      reached.add(dict);
      mendParents(dict);

      let model: PDFAcroField | undefined;
      try {
        model = createPDFAcroField(dict, ref);
      } catch {
        // Neither it nor a parent says what kind of field it is: at most a container.
      }
      const kids = dict.lookup(KIDS);
      if (!model || model instanceof PDFAcroNonTerminal) {
        if (kids instanceof PDFArray) visit(kids.asArray());
        continue;
      }
      const field = fillable(model, ref, doc);
      if (!field) continue;
      // A kid that is not there is no widget; pdf-lib expects every one to be.
      if (kids instanceof PDFArray) {
        for (let index = kids.size() - 1; index >= 0; index--) {
          if (!(kids.lookup(index) instanceof PDFDict)) kids.remove(index);
        }
      }
      all.push(field);
      for (const widget of field.acroField.getWidgets()) owners.set(widget.dict, field);
    }
  };
  visit(listed.asArray());
  return { all, owners, reached };
}

function fillable(model: PDFAcroField, ref: PDFRef, doc: PDFDocument): FormField | undefined {
  if (model instanceof PDFAcroText) return PDFTextField.of(model, ref, doc);
  if (model instanceof PDFAcroComboBox) return PDFDropdown.of(model, ref, doc);
  if (model instanceof PDFAcroListBox) return PDFOptionList.of(model, ref, doc);
  if (model instanceof PDFAcroCheckBox) return PDFCheckBox.of(model, ref, doc);
  if (model instanceof PDFAcroRadioButton) return PDFRadioGroup.of(model, ref, doc);
  return undefined;
}

/**
 * A parent that is not there is no parent, and neither is one that leads back
 * to its own child. Readers stop at both; pdf-lib would fail, or never return.
 */
function mendParents(dict: PDFDict): void {
  const chain = new Set<PDFDict>();
  for (let node = dict; ;) {
    chain.add(node);
    const parent = node.lookup(PARENT);
    if (!(parent instanceof PDFDict) || chain.has(parent)) {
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
function adopt(listed: PDFArray, reached: ReadonlySet<PDFDict>, ref: PDFRef, dict: PDFDict): void {
  mendParents(dict);
  while (!reached.has(dict)) {
    const parentRef = dict.get(PARENT);
    const parent = dict.lookup(PARENT);
    if (!(parentRef instanceof PDFRef) || !(parent instanceof PDFDict)) {
      listed.push(ref);
      return;
    }
    const kids = parent.lookup(KIDS);
    if (kids instanceof PDFArray && kids.indexOf(ref) === undefined) kids.push(ref);
    ref = parentRef;
    dict = parent;
  }
}

/** A field's name as readers build it: its own and its parents', joined by dots. Levels without a name are left out. */
function fullName(field: FormField): string {
  const names: string[] = [];
  for (let node: PDFObject | undefined = field.acroField.dict; node instanceof PDFDict; node = node.lookup(PARENT)) {
    const name = node.lookup(NAME);
    if (name instanceof PDFString || name instanceof PDFHexString) names.unshift(name.decodeText());
  }
  return names.join('.');
}
