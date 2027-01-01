import {
  AcroButtonFlags, PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, type PDFDocument, type PDFObject,
} from '@cantoo/pdf-lib';
import { dropOddName } from '../odd-form.ts';
import type { Copier } from './copier.ts';
import { inherited } from './duplicate.ts';
import { FreeNames, textIn } from './names.ts';

const name = PDFName.of;

/**
 * Cuts from the field tree everything without a widget on a chosen page. `widgets` are those that are on one, each with the
 * number of its page. Returns the top fields left, each with the first page that it is on.
 */
export function pruneFields(doc: PDFDocument, widgets: ReadonlyMap<PDFRef, number>): Map<PDFRef, number> {
  const { context } = doc;
  const roots = new Map<PDFRef, number>();
  for (const [widget, page] of widgets) {
    let ref = widget;
    for (let level = 0; level < 50; level++) {
      const field = context.lookup(ref) as PDFDict;
      // The new form lists every field, also one that the old one left out, and nobody minded its name.
      dropOddName(field);
      const parent = field.get(name('Parent'));
      if (!(parent instanceof PDFRef) || !(context.lookup(parent) instanceof PDFDict)) break;
      ref = parent;
    }
    roots.set(ref, Math.min(roots.get(ref) ?? page, page));
  }
  const seen = new Set<PDFRef>();
  const prune = (ref: PDFRef): boolean => {
    if (widgets.has(ref)) return true;
    if (seen.has(ref)) return false;
    seen.add(ref);
    const field = context.lookup(ref);
    const kids = field instanceof PDFDict && field.lookup(name('Kids'));
    if (!(kids instanceof PDFArray)) return false;
    const kept = kids.asArray().filter((kid): kid is PDFRef => kid instanceof PDFRef && prune(kid));
    if (kept.length < kids.size()) forgetButtons(field as PDFDict, kids, new Set(kept));
    (field as PDFDict).set(name('Kids'), context.obj(kept));
    return kept.length > 0;
  };
  return new Map([...roots].filter(([ref]) => prune(ref)));
}

/** A group of buttons says what each of them stands for, by the place that it has among them, and which one is chosen. */
function forgetButtons(group: PDFDict, buttons: PDFArray, kept: ReadonlySet<PDFObject>): void {
  if (inherited(group, 'FT') !== name('Btn')) return;
  const values = group.lookup(name('Opt'));
  /** What the group says if one of these is chosen: the name of how that button looks then, or what it stands for. */
  const saidFor = (isKept: boolean) => new Set(buttons.asArray().flatMap((button, index) => {
    if (kept.has(button) !== isKept) return [];
    const dict = group.context.lookup(button);
    const looks = dict instanceof PDFDict ? dict.lookup(name('AP')) : undefined;
    const normal = looks instanceof PDFDict ? looks.lookup(name('N')) : undefined;
    const states = normal instanceof PDFDict ? normal.keys() : [];
    return [...states, values instanceof PDFArray && index < values.size() ? values.lookup(index) : undefined].map(textIn);
  }));
  const [ofKept, ofOthers] = [saidFor(true).add('Off'), saidFor(false)];
  for (const key of ['V', 'DV'].map(name)) {
    const chosen = textIn(group.lookup(key));
    if (chosen !== undefined && ofOthers.has(chosen) && !ofKept.has(chosen)) group.set(key, name('Off'));
  }
  if (values instanceof PDFArray) group.set(name('Opt'), group.context.obj(values.asArray().filter((_, index) => kept.has(buttons.get(index)))));
}

/** Whether this is one button of a choice, and no field holds it together with the others. Some programs write them like that. */
function isRoundButton(field: PDFDict): boolean {
  const flags = field.lookup(name('Ff'));
  return !field.has(name('Kids')) && field.lookup(name('FT')) === name('Btn') && flags instanceof PDFNumber && (flags.asNumber() & AcroButtonFlags.Radio) !== 0;
}

/** The fields that these lead to, each with its whole name. One that holds only others is not among them, but its name is a part of theirs. */
function* fieldsBelow({ context }: PDFDocument, refs: Iterable<PDFObject>): Generator<[whole: string, field: PDFDict]> {
  const open = Array.from(refs, (ref) => ({ ref, above: '' })).reverse();
  const met = new Set<PDFObject>();
  for (let next = open.pop(); next; next = open.pop()) {
    const field = context.lookup(next.ref);
    if (!(field instanceof PDFDict) || met.has(field)) continue;
    met.add(field);
    const whole = [next.above, textIn(field.lookup(TITLE)) ?? ''].filter(Boolean).join('.');
    const kids = field.lookup(name('Kids'));
    // What has no name of its own is a place where the field is shown.
    const parts = kids instanceof PDFArray ? kids.asArray().filter((kid) => asDict(context.lookup(kid))?.has(TITLE)) : [];
    for (const ref of parts.reverse()) open.push({ ref, above: whole });
    if (parts.length === 0 && whole) yield [whole, field];
  }
}

const TITLE = name('T');
const asDict = (object: PDFObject | undefined): PDFDict | undefined => (object instanceof PDFDict ? object : undefined);

/** What is filled in, for it to be compared with something else. */
function answerIn(field: PDFDict): string {
  const answer = inherited(field, 'V');
  // Each of several round buttons says only whether it is the chosen one.
  return !answer || answer === name('Off') || isRoundButton(field) ? '' : textIn(answer) ?? String(answer);
}

/**
 * A form that goes by names of its own. Mostly it is all that one file has. But if a program has put two filled copies of a form
 * into one file, each of them is one.
 */
interface Form {
  /** What the first part of each name is now. The others are of fields inside that one. */
  names: Map<string, string>;
  /** The fields, by their whole names in the old file. */
  fields: Map<string, Filled>;
}

/** On which page a field is, and what it says there. */
interface Filled {
  page: number;
  answer: string;
  isButton: boolean;
}

/** Whether two fields of one name say different things. Of boxes side by side it may be that only one can be ticked. */
const differ = (one: Filled, other: Filled): boolean => one.answer !== other.answer && !(one.isButton && one.page === other.page);

/** Keeps forms fillable. Fields with the same name in two files must not become one field. */
export class FormMerger {
  private readonly fields: PDFRef[] = [];
  private readonly names = new FreeNames();
  private readonly resources: PDFDict;
  private needAppearances = false;

  constructor(private readonly result: PDFDocument) {
    this.resources = result.context.obj({});
  }

  /** Puts the fields of a document in order that are to come along, before they are copied. `roots` is what `pruneFields` gives. */
  settle(doc: PDFDocument, roots: ReadonlyMap<PDFRef, number>): void {
    const settings = asDict(doc.catalog.lookup(name('AcroForm')));
    for (const ref of roots.keys()) {
      const field = doc.context.lookup(ref, PDFDict);
      // Settings for the whole form move to its fields, since the other file has its own.
      for (const key of ['DA', 'Q'].map(name)) {
        const value = settings?.get(key);
        if (value && !field.has(key)) field.set(key, value);
      }
    }
    for (const [root, form] of this.formsIn(doc, roots)) {
      const written = textIn(root.lookup(TITLE));
      const own = written === undefined ? undefined : this.nameIn(form, written);
      if (own !== written) root.set(TITLE, PDFHexString.fromText(own!));
    }
  }

  /**
   * The form that each of these fields belongs to. By the standard all fields of one name are one, and whoever fills in one of them
   * fills in the others. Some programs write a field like that if it is in several places. So within a file the name stays.
   *
   * But if two of one name say different things, they are not one. Then the file was put together from filled copies, and a new one
   * begins on every page that has a name once more. That goes for all its names: whoever filled in two copies may have the same town
   * in both by chance.
   */
  private formsIn(doc: PDFDocument, roots: ReadonlyMap<PDFRef, number>): Map<PDFDict, Form> {
    const all = Array.from(roots, ([ref, page]) => {
      const fields = Array.from(fieldsBelow(doc, [ref]), ([whole, field]): [string, Filled] =>
        [whole, { page, answer: answerIn(field), isButton: inherited(field, 'FT') === name('Btn') }]);
      return { root: doc.context.lookup(ref, PDFDict), fields };
    });
    const firsts = new Map(all.flatMap(({ fields }) => fields).reverse());
    const hasCopies = all.some(({ fields }) => fields.some(([whole, field]) => differ(firsts.get(whole)!, field)));

    const forms = new Map<PDFDict, Form>();
    let form: Form = { names: new Map(), fields: new Map() };
    for (const { root, fields } of all) {
      const isAnother = ([whole, field]: [string, Filled]) => {
        const known = form.fields.get(whole);
        return known !== undefined && (known.page !== field.page || differ(known, field));
      };
      if (hasCopies && fields.some(isAnother)) form = { names: new Map(), fields: new Map() };
      for (const [whole, field] of fields) form.fields.set(whole, field);
      forms.set(root, form);
    }
    return forms;
  }

  /** What a name of this form is now. Those of two forms have different ones from their first part on. */
  private nameIn({ names }: Form, written: string): string {
    const first = written.split('.', 1)[0]!;
    const own = names.get(first) ?? this.names.take(first);
    names.set(first, own);
    return own + written.slice(first.length);
  }

  /** Lists the fields once they are copied. */
  add(doc: PDFDocument, copier: Copier, roots: Iterable<PDFRef>): void {
    const fields = Array.from(roots, (root) => copier.copy(root) as PDFRef);
    if (fields.length === 0) return;
    for (const field of fields) this.fields.push(field);
    const settings = asDict(doc.catalog.lookup(name('AcroForm')));
    this.needAppearances ||= String(settings?.lookup(name('NeedAppearances'))) === 'true';
    const resources = asDict(settings?.lookup(name('DR')));
    for (const category of resources?.keys() ?? []) {
      const entries = resources!.lookup(category);
      if (!(entries instanceof PDFDict)) continue;
      if (!this.resources.has(category)) this.resources.set(category, this.result.context.obj({}));
      const merged = this.resources.lookup(category, PDFDict);
      for (const [key, value] of entries.entries()) if (!merged.has(key)) merged.set(key, copier.copy(value));
    }
  }

  finish(): void {
    if (this.fields.length === 0) return;
    const form = this.result.context.obj({ Fields: this.fields, DR: this.resources });
    if (this.needAppearances) form.set(name('NeedAppearances'), this.result.context.obj(true));
    this.result.catalog.set(name('AcroForm'), this.result.context.register(form));
  }
}
