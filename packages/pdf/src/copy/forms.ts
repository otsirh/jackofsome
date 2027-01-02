import {
  AcroButtonFlags, AcroFieldFlags, PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, type PDFContext, type PDFDocument,
  type PDFObject, type PDFPage, type PDFPageLeaf,
} from '@cantoo/pdf-lib';
import { dropOddName } from '../odd-form.ts';
import { actionsFrom, actionsOn } from './actions.ts';
import type { Copier } from './copier.ts';
import { isPage, notesOf } from './drawn.ts';
import { inherited } from './duplicate.ts';
import { FormLists } from './form-lists.ts';
import { FreeNames, namesIn, textIn } from './names.ts';
import { withParents } from './resources.ts';
import { fieldsNamedIn, madeIn, renameFields, scriptOf, setScript, silence, usesAnyOf } from './scripts.ts';

const name = PDFName.of;

const KIDS = name('Kids');
const PARENT = name('Parent');

/**
 * Has each field and each of its places say which field it belongs to, if only the list of that one says so. Some programs forget
 * it. Without that, what the field above says for all of them would stay behind: the name, and what is filled in.
 */
export function nameParents(doc: PDFDocument): void {
  const listed = (dict: PDFDict | undefined, key: PDFName) => {
    const list = dict?.lookup(key);
    return list instanceof PDFArray ? list.asArray().reverse() : [];
  };
  const open: { ref: PDFObject; above?: PDFRef }[] = listed(asDict(doc.catalog.lookup(name('AcroForm'))), name('Fields')).map((ref) => ({ ref }));
  const met = new Set<PDFObject>();
  // In the order of the lists, as pdf.js does: if several have it, it belongs to the first one.
  for (let next = open.pop(); next; next = open.pop()) {
    const { ref, above } = next;
    const field = asDict(doc.context.lookup(ref));
    // A damaged list may lead to the pages, or to a comment. These belong to no field.
    if (!field || !(ref instanceof PDFRef) || met.has(ref) || isPage(field)) continue;
    met.add(ref);
    const kind = field.lookup(name('Subtype'));
    if (above && !field.has(PARENT) && (!kind || kind === name('Widget'))) field.set(PARENT, above);
    for (const kid of listed(field, KIDS)) open.push({ ref: kid, above: ref });
  }
}

/** The place of a field, and all the fields above it, one after the other. */
function lineAbove({ context }: PDFDocument, place: PDFRef): Set<PDFRef> {
  const line = new Set<PDFRef>();
  for (let ref: PDFObject | undefined = place; ref instanceof PDFRef && !line.has(ref);) {
    const field: PDFObject | undefined = context.lookup(ref);
    if (!(field instanceof PDFDict)) break;
    line.add(ref);
    ref = field.get(PARENT);
  }
  return line;
}

/**
 * Has each field list all that says to belong to it. Some programs forget that, or go on with the list from before. Readers that
 * begin with the pages find such a field all the same. Those that begin with the list of the form do not.
 */
function completeLists(doc: PDFDocument, places: Iterable<PDFRef>): void {
  const { context } = doc;
  const below = new Map<PDFRef, Set<PDFRef>>();
  for (const place of places) {
    const line = [...lineAbove(doc, place)];
    for (const [index, field] of line.slice(1).entries()) below.set(field, (below.get(field) ?? new Set()).add(line[index]!));
  }
  for (const [ref, parts] of below) {
    const field = context.lookup(ref, PDFDict);
    const listed = field.lookup(KIDS);
    const known = new Set(listed instanceof PDFArray ? listed.asArray() : []);
    const missing = [...parts].filter((part) => !known.has(part));
    if (missing.length > 0 && !isPage(field)) field.set(KIDS, context.obj([...(listed instanceof PDFArray ? listed.asArray() : []), ...missing]));
  }
}

/** The places of fields on a page, as far as they are objects of their own. */
function placesOn(page: PDFPageLeaf): PDFRef[] {
  const notes = page.lookup(name('Annots'));
  return notes instanceof PDFArray ? notes.asArray().filter((entry) => entry instanceof PDFRef).filter((entry) => asDict(page.context.lookup(entry))?.lookup(name('Subtype')) === name('Widget')) : [];
}

/**
 * Cuts from the field tree everything without a widget on a chosen page. `widgets` are those that are on one, each with the
 * number of its page. Returns the top fields left, each with the first page that it is on.
 */
function pruneFields(doc: PDFDocument, widgets: ReadonlyMap<PDFRef, number>): Map<PDFRef, number> {
  const roots = new Map<PDFRef, number>();
  const kept = new Set<PDFObject>();
  for (const [widget, page] of widgets) {
    const line = [...lineAbove(doc, widget)];
    for (const ref of line) kept.add(ref);
    const root = line.at(-1)!;
    roots.set(root, Math.min(roots.get(root) ?? page, page));
  }
  for (const ref of kept) {
    const field = doc.context.lookup(ref, PDFDict);
    // The new form lists every field, also one that the old one left out, and nobody minded its name.
    dropOddName(field);
    const kids = field.lookup(KIDS);
    if (!(kids instanceof PDFArray)) continue;
    const left = kids.asArray().filter((kid) => kept.has(kid));
    if (left.length === kids.size()) continue;
    forgetButtons(field, kids, new Set(left));
    if (left.length > 0) field.set(KIDS, doc.context.obj(left));
    else field.delete(KIDS);
  }
  return roots;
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
function* fieldsBelow({ context }: PDFDocument, refs: Iterable<PDFObject>): Generator<[whole: string, field: PDFDict, ref: PDFObject]> {
  const open = Array.from(refs, (ref) => ({ ref, above: '' })).reverse();
  const met = new Set<PDFObject>();
  for (let next = open.pop(); next; next = open.pop()) {
    const field = context.lookup(next.ref);
    if (!(field instanceof PDFDict) || met.has(field)) continue;
    met.add(field);
    const whole = [next.above, textIn(field.lookup(TITLE)) ?? ''].filter(Boolean).join('.');
    const kids = field.lookup(name('Kids'));
    // What has no name of its own is a place where the field is shown. And a damaged list may have a part of another field, or a comment.
    const parts = (kids instanceof PDFArray ? kids.asArray() : []).filter((kid) => {
      const part = asDict(context.lookup(kid));
      return part?.has(TITLE) && part.lookup(PARENT) === field;
    });
    for (const ref of parts.reverse()) open.push({ ref, above: whole });
    if (parts.length === 0 && whole) yield [whole, field, next.ref];
  }
}

const TITLE = name('T');
/** In what font, size and colour something is written. */
const STYLE = name('DA');
/** Whether this is as good as nothing to pdf.js. It goes by what the whole form says then, and not by a field above. */
const saysNothing = (value: PDFObject | undefined): boolean => value === undefined || ['null', 'false', '0', '()', '<>'].includes(String(value));
const asDict = (object: PDFObject | undefined): PDFDict | undefined => (object instanceof PDFDict ? object : undefined);

/** These names, each under itself and under every group that it is in. */
function byGroup(names: Iterable<string>): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const whole of names) {
    for (let end = 0; end < whole.length;) {
      const next = whole.indexOf('.', end + 1);
      end = next < 0 ? whole.length : next;
      const group = whole.slice(0, end);
      const known = groups.get(group);
      if (known) known.push(whole);
      else groups.set(group, [whole]);
    }
  }
  return groups;
}

/** What a field does to work itself out from others. */
const calculationOf = (field: PDFDict): PDFObject | undefined =>
  withParents(field).map((one) => asDict(one.lookup(name('AA')))?.lookup(name('C'))).find((action) => action !== undefined);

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
  /** A list of them all in the file, once something asks for it. */
  all?: PDFRef;
}

const emptyForm = (): Form => ({ names: new Map(), fields: new Map() });

/** The first page that a field is on, and what it says. */
interface Filled {
  ref: PDFObject;
  page: number;
  answer: string;
  isButton: boolean;
}

/** What comes along of the form of a document. */
export interface Settled {
  /** The top fields. */
  roots: PDFRef[];
  /** The fields that work themselves out, in the order in which they do. */
  order: PDFRef[];
  /** The pages on which something does not work any more, by their places among the chosen ones. */
  stopped: Set<number>;
}

/** Whether two fields of one name say different things. Of boxes side by side it may be that only one can be ticked. */
const differ = (one: Filled, other: Filled): boolean => one.answer !== other.answer && !(one.isButton && one.page === other.page);

/**
 * Keeps forms fillable. Fields with the same name in two files must not become one field.
 *
 * What a field does by a script, such as adding up others, comes along if it still can do just that. A script reaches for fields by
 * their names. So it has to say the new ones, and all fields that it names have to be there: a sum leaves out without a word what
 * it does not find, and a wrong number is worse than none. Nor may it use a function that only the scripts of the whole document
 * have, because those stay behind. What fails that is taken out, and `stopped` has the page.
 *
 * If a script puts a name together on the way, nobody can say which fields it means. It may go through all rows of an invoice for as
 * long as there is one more, and find those of another invoice after its own. It stays only if its form is whole and the only one.
 */
export class FormMerger {
  /** Copied pages on which something does not work any more. */
  readonly stopped = new Set<PDFPage>();
  private readonly fields: PDFRef[] = [];
  private readonly order: PDFRef[] = [];
  private readonly names = new FreeNames();
  private readonly lists: FormLists;
  private needAppearances = false;
  /** How many forms there are. What reaches for fields and has none in its own file counts as one too. */
  private count = 0;

  constructor(private readonly result: PDFDocument) {
    this.lists = new FormLists(result);
  }

  /**
   * Puts the fields of a document in order that are to come along, before they are copied. `widgets` are the places of fields on the
   * chosen pages, each with the number of its page, and `notes` all that is kept on each of these.
   */
  settle(doc: PDFDocument, widgets: ReadonlyMap<PDFRef, number>, chosen: PDFPage[], notes: PDFDict[][]): Settled {
    const { context } = doc;
    const settings = asDict(doc.catalog.lookup(name('AcroForm')));
    const listed = (key: string): PDFObject[] => {
      const list = settings?.lookup(name(key));
      return list instanceof PDFArray ? list.asArray() : [];
    };
    const onPages = doc.getPages().flatMap(({ node }) => notesOf(node)).filter((note) => note.lookup(name('Subtype')) === name('Widget'));
    completeLists(doc, new Set([...widgets.keys(), ...doc.getPages().flatMap(({ node }) => placesOn(node))]));
    const before = new Set(Array.from(fieldsBelow(doc, [...listed('Fields'), ...onPages.map((note) => withParents(note).at(-1)!)]), ([whole]) => whole));
    const calculated = listed('CO');
    const pages = pruneFields(doc, widgets);
    const roots = [...pages.keys()];
    for (const ref of roots) {
      const field = context.lookup(ref, PDFDict);
      // Settings for the whole form move to its fields, since the other file has its own.
      for (const key of ['DA', 'Q'].map(name)) {
        const value = settings?.get(key);
        if (value && !field.has(key)) field.set(key, value);
      }
    }
    const style = settings?.get(STYLE);
    for (const place of widgets.keys()) {
      const said = withParents(context.lookup(place, PDFDict)).find((one) => one.has(STYLE));
      if (style && said && saysNothing(said.lookup(STYLE))) said.set(STYLE, style);
    }

    const order = new Set(calculated.map((ref) => context.lookup(ref)).filter((field) => field instanceof PDFDict).map((field) =>
      withParents(field).flatMap((one) => textIn(one.lookup(TITLE)) || []).reverse().join('.')));
    const formOf = this.formsIn(doc, pages, new Set(calculated));
    for (const [root, form] of formOf) {
      const written = textIn(root.lookup(TITLE));
      const own = written === undefined ? undefined : this.nameIn(form, written);
      if (own !== written) root.set(TITLE, PDFHexString.fromText(own!));
    }
    const { stopped, silenced } = this.settleActions(doc, before, formOf, chosen, notes);
    // Of several fields of one name perhaps only one is listed, and that may stay behind.
    const inOrder = [...new Set(formOf.values())].flatMap(({ fields }) => [...order].flatMap((whole) => fields.get(whole)?.ref ?? []));
    return { roots, order: stillCalculated(context, inOrder.filter((ref) => ref instanceof PDFRef), silenced), stopped };
  }

  /**
   * The form that each of these fields belongs to. By the standard all fields of one name are one, and whoever fills in one of them
   * fills in the others. Some programs write a field like that if it is in several places. So within a file the name stays.
   *
   * But if two of one name say different things, they are not one. Then the file was put together from filled copies, and a new one
   * begins on every page that has a name once more. That goes for all its names: whoever filled in two copies may have the same town
   * in both by chance.
   */
  private formsIn(doc: PDFDocument, roots: ReadonlyMap<PDFRef, number>, calculated: ReadonlySet<PDFObject>): Map<PDFDict, Form> {
    const all = Array.from(roots, ([top, page]) => {
      const fields = Array.from(fieldsBelow(doc, [top]), ([whole, field, ref]): [string, Filled] =>
        [whole, { ref, page, answer: answerIn(field), isButton: inherited(field, 'FT') === name('Btn') }]);
      return { root: doc.context.lookup(top, PDFDict), fields };
    });
    const firsts = new Map(all.flatMap(({ fields }) => fields).reverse());
    const hasCopies = all.some(({ fields }) => fields.some(([whole, field]) => differ(firsts.get(whole)!, field)));

    const forms = new Map<PDFDict, Form>();
    let form = emptyForm();
    for (const { root, fields } of all) {
      const isAnother = ([whole, field]: [string, Filled]) => {
        const known = form.fields.get(whole);
        return known !== undefined && (known.page !== field.page || differ(known, field));
      };
      if (hasCopies && fields.some(isAnother)) form = emptyForm();
      for (const [whole, field] of fields) if (!form.fields.has(whole) || calculated.has(field.ref)) form.fields.set(whole, field);
      forms.set(root, form);
    }
    return forms;
  }

  /**
   * Goes through all that the chosen pages do. `before` has the names of all fields that the document had. Gives the actions that
   * do nothing any more, and the pages that they are on.
   */
  private settleActions(
    doc: PDFDocument, before: ReadonlySet<string>, formOf: ReadonlyMap<PDFDict, Form>, chosen: PDFPage[], notes: PDFDict[][],
  ): { silenced: Set<PDFDict>; stopped: Set<number> } {
    const forms = [...new Set(formOf.values())];
    const isWhole = forms.length < 2 && [...before].every((whole) => forms[0]?.fields.has(whole));
    const groups = byGroup(before);
    /** All fields that a name stands for. With a number behind it, it may be for one of the places that a field is in. */
    const meantBy = (written: string) => groups.get(written) ?? groups.get(written.replace(/\.\d+$/, '')) ?? [];
    const isGone = ({ fields }: Form, written: string) => meantBy(written).some((whole) => !fields.has(whole));

    /** What each action is for: the pages and the forms that it is on. */
    const uses = new Map<PDFDict, { pages: Set<number>; forms: Set<Form> }>();
    /** The pages that each note and each field is on. */
    const on = new Map<PDFObject | undefined, Set<number>>();
    let form = forms[0] ?? emptyForm();
    notes.forEach((onPage, page) => {
      const lines = onPage.map(withParents);
      // What is on a page and is no field goes with the form that is there, or else with the one before.
      form = lines.map((line) => formOf.get(line.at(-1)!)).find(Boolean) ?? form;
      for (const line of [[chosen[page]!.node], ...lines]) {
        for (const owner of line) {
          on.set(owner, (on.get(owner) ?? new Set()).add(page));
          for (const action of actionsOn(owner)) {
            const use = uses.get(action) ?? { pages: new Set(), forms: new Set() };
            uses.set(action, use);
            use.pages.add(page);
            use.forms.add(formOf.get(line.at(-1)!) ?? form);
          }
        }
      }
    });

    const ofDocument = scriptsOfAll(doc);
    let madeElsewhere: Set<string> | undefined;
    let isReaching = false;
    const silenced = new Set<PDFDict>();
    const stopped = new Set<number>();
    for (const [action, { pages, forms: [own, another] }] of uses) {
      const script = scriptOf(action);
      if (!script) {
        this.settleList(action, own!, (written) => isGone(own!, written), (entry) => on.has(doc.context.lookup(entry)));
        continue;
      }
      const named = fieldsNamedIn(script);
      if (named?.length !== 0) isReaching = true;
      madeElsewhere ??= new Set([...ofDocument, ...scriptsOfOthers(doc, new Set(chosen))].flatMap(madeIn));
      // If two forms share a script, it can say the names of only one.
      const works = named ? !named.some((written) => another || isGone(own!, written)) : isWhole && !another;
      if (!works || usesAnyOf(script, madeElsewhere)) {
        silence(action);
        silenced.add(action);
        for (const page of pages) stopped.add(page);
      } else if (named) {
        const renamed = renameFields(script, (written) => this.nameIn(own!, written));
        if (named.some((written) => this.nameIn(own!, written) !== written)) setScript(action, renamed);
      }
    }
    // Nobody does with the fields any more what the document did as a whole, such as putting in the date when it is opened.
    const reached = ofDocument.map(fieldsNamedIn);
    for (const whole of reached.includes(undefined) ? before : [...new Set(reached.flatMap((names) => names!))].flatMap(meantBy)) {
      for (const { fields } of forms) for (const page of on.get(doc.context.lookup(fields.get(whole)?.ref)) ?? []) stopped.add(page);
    }
    this.count += forms.length || Number(isReaching);
    return { silenced, stopped };
  }

  /** Some buttons clear fields, send them off or hide them. They say which ones, by themselves or by their names, or mean all that there are. */
  private settleList(action: PDFDict, form: Form, isGone: (written: string) => boolean, isKept: (entry: PDFObject) => boolean): void {
    const { context } = action;
    const kind = action.lookup(name('S'));
    const isHiding = kind === name('Hide');
    if (!isHiding && kind !== name('ResetForm') && kind !== name('SubmitForm')) return;
    const key = name(isHiding ? 'T' : 'Fields');
    const value = action.lookup(key);
    const listed = value instanceof PDFArray ? value.asArray() : value ? [action.get(key)!] : [];
    const left = listed.flatMap((entry) => {
      const written = textIn(context.lookup(entry));
      if (written === undefined) return [entry];
      return isGone(written) ? [] : [PDFHexString.fromText(this.nameIn(form, written))];
    });
    if (left.some((entry) => entry instanceof PDFHexString || isKept(entry))) {
      action.set(key, value instanceof PDFArray ? context.obj(left) : left[0]!);
      return;
    }
    const flags = action.lookup(name('Flags'));
    const bits = flags instanceof PDFNumber ? flags.asNumber() : 0;
    // With the first bit, all but those in the list.
    if (isHiding || (listed.length > 0 && !(bits & 1))) {
      silence(action);
      return;
    }
    // All that there are would be those of the other files too.
    action.set(key, (form.all ??= context.register(context.obj(Array.from(form.fields.keys(), (whole) => PDFHexString.fromText(this.nameIn(form, whole)))))));
    action.set(name('Flags'), PDFNumber.of(bits & ~1));
  }

  /** What a name of this form is now. Those of two forms have different ones from their first part on. */
  private nameIn({ names }: Form, written: string): string {
    const first = written.split('.', 1)[0]!;
    const own = names.get(first) ?? this.names.take(first);
    names.set(first, own);
    return own + written.slice(first.length);
  }

  /** Lists the fields once they are copied. `copies` are the chosen pages. */
  add(doc: PDFDocument, copier: Copier, { roots, order, stopped }: Settled, copies: PDFPage[]): void {
    for (const page of stopped) this.stopped.add(copies[page]!);
    for (const root of roots) this.fields.push(copier.copy(root) as PDFRef);
    for (const field of order) this.order.push(copier.copy(field) as PDFRef);
    if (roots.length === 0) return;
    const settings = asDict(doc.catalog.lookup(name('AcroForm')));
    this.needAppearances ||= String(settings?.lookup(name('NeedAppearances'))) === 'true';
    this.lists.add(asDict(settings?.lookup(name('DR'))), copier, new Set(copies.flatMap(({ node }) => notesOf(node)).flatMap(withParents)));
  }

  /** Puts the forms together. `pages` are all that were copied. */
  finish(pages: PDFPage[]): void {
    const silenced = new Set<PDFDict>();
    for (const page of this.count > 1 ? pages : []) {
      for (const action of [page.node, ...notesOf(page.node).flatMap(withParents)].flatMap((owner) => [...actionsOn(owner)])) {
        const script = scriptOf(action);
        if (script && !fieldsNamedIn(script)) {
          silence(action);
          silenced.add(action);
        }
        if (silenced.has(action)) this.stopped.add(page);
      }
    }
    if (this.fields.length === 0) return;
    const { context } = this.result;
    const form = context.obj({ Fields: this.fields, DR: this.lists.lists });
    const order = stillCalculated(context, this.order, silenced);
    if (order.length > 0) form.set(name('CO'), context.obj(order));
    if (this.needAppearances) form.set(name('NeedAppearances'), context.obj(true));
    this.result.catalog.set(name('AcroForm'), context.register(form));
  }
}

/** Those of these fields that still work themselves out. Into the others somebody has to write now, and so somebody can. */
function stillCalculated(context: PDFContext, fields: PDFRef[], silenced: ReadonlySet<PDFDict>): PDFRef[] {
  return fields.filter((ref) => {
    const field = context.lookup(ref, PDFDict);
    if (!Array.from(actionsFrom([calculationOf(field)])).some((action) => silenced.has(action))) return true;
    const flags = inherited(field, 'Ff');
    if (flags instanceof PDFNumber) field.set(name('Ff'), PDFNumber.of(flags.asNumber() & ~AcroFieldFlags.ReadOnly));
    return false;
  });
}

const scriptsIn = (actions: Iterable<PDFDict>): string[] => Array.from(actions, scriptOf).filter((script) => script !== undefined);

/** The scripts of the document as a whole. They stay behind. */
function scriptsOfAll({ catalog }: PDFDocument): string[] {
  const named = asDict(catalog.lookup(name('Names')))?.lookup(name('JavaScript'));
  return scriptsIn([...actionsFrom([catalog.lookup(name('OpenAction')), ...Array.from(namesIn(named), ([, action]) => action)]), ...actionsOn(catalog)]);
}

/** And those of the pages that stay behind. */
function scriptsOfOthers(doc: PDFDocument, chosen: ReadonlySet<PDFPage>): string[] {
  const others = doc.getPages().filter((page) => !chosen.has(page)).map(({ node }) => node);
  return scriptsIn([...others, ...others.flatMap(notesOf).flatMap(withParents)].flatMap((owner) => [...actionsOn(owner)]));
}
