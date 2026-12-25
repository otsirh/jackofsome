import {
  PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFPage, PDFPageLeaf, PDFRef, PDFString,
  type PDFDocument, type PDFObject,
} from '@cantoo/pdf-lib';
import { Copier } from './copier.ts';
import { duplicate, inherited } from './duplicate.ts';
import { usedResources } from './resources.ts';

const name = PDFName.of;

/**
 * Copies chosen pages of other documents into a new one, each with what it
 * shows and nothing else. Whatever belongs to a page that was not chosen stays
 * behind, however the chosen pages are tied to it: by a link, a form field, a
 * button, or a list of resources that all the pages share.
 */
export class PageCopier {
  private readonly forms: FormMerger;
  private readonly layers: Layers = { all: [], off: [] };
  /** Copied pages whose content could not be read. They came with their whole list of resources, used or not. */
  readonly unread: PDFPage[] = [];

  constructor(private readonly result: PDFDocument) {
    this.forms = new FormMerger(result);
  }

  /**
   * The chosen pages of `doc`, for the caller to add in whatever order, each turned the way pdf.js shows it.
   * `doc` is taken apart on the way and is of no use afterwards.
   * `standIns` are pages already in the new document that take the place of others: links to those lead to them.
   */
  copy(doc: PDFDocument, indexes: number[], standIns: ReadonlyMap<number, PDFPage> = new Map()): PDFPage[] {
    const { result } = this;
    const all = doc.getPages();
    const taken = new Set<PDFPage>();
    const chosen = indexes.map((index) => {
      const page = all[index];
      if (!page) throw new Error(`Page ${index + 1} is missing`);
      // The file may list one page in several places. What is done to it in one of them must not be done in the others.
      if (taken.has(page)) return duplicate(page);
      taken.add(page);
      return page;
    });
    const targets = new Map(chosen.map((page) => [page.ref, result.context.nextRef()]));
    for (const [index, page] of standIns) {
      const replaced = all[index];
      if (replaced && !targets.has(replaced.ref)) targets.set(replaced.ref, page.ref);
    }
    const destinations = readDestinations(doc);
    const fields = new Set<PDFRef>();

    // First everything is put in order in the source, which is thrown away
    // afterwards, so that copying does not reach for anything that must stay behind.
    const leftOut = annotationsAndFields(doc);
    const annotations = chosen.map((page) => keepAnnotations(doc, page.node, targets, destinations, fields));
    const roots = pruneFields(doc, fields);
    // What is kept comes along, with the fields it hangs on.
    for (const kept of annotations.flat()) {
      let ref: PDFObject | undefined = kept;
      for (let level = 0; ref instanceof PDFRef && level < 50; level++) {
        leftOut.delete(ref);
        const above: PDFObject | undefined = doc.context.lookup(ref);
        ref = above instanceof PDFDict ? above.get(name('Parent')) : undefined;
      }
    }
    const copier = new Copier(doc.context, result.context, targets, leftOut);

    const copies = chosen.map((page, position) => {
      const leaf = PDFPageLeaf.fromMapWithContext(new Map([[name('Type'), name('Page')]]), result.context);
      const ref = targets.get(page.ref)!;
      const copy = PDFPage.of(leaf, ref, result);
      // Before anything is copied: what the page never uses must not be reached at all.
      let resources: PDFDict | undefined;
      try {
        resources = usedResources(page.node);
      } catch {
        this.unread.push(copy);
      }
      if (resources) leaf.set(RESOURCES, copier.copy(resources, RESOURCES));
      leaf.set(ROTATE, PDFNumber.of(shownRotation(page.node)));
      for (const key of TAKEN) {
        const value = INHERITED.has(key) ? page.node.getInheritableAttribute(key) : page.node.get(key);
        if (value && !leaf.has(key)) leaf.set(key, copier.copy(value, key));
      }
      if (annotations[position]!.length > 0) leaf.set(name('Annots'), copier.copy(doc.context.obj(annotations[position]!)));
      result.context.assign(ref, leaf);
      return copy;
    });

    this.forms.add(doc, copier, roots);
    copyLayers(doc, copier, this.layers);
    return copies;
  }

  /** The forms and the layers of all that was copied. Once, after the last document. */
  finish(): void {
    this.forms.finish();
    addLayers(this.result, this.layers);
  }
}

const RESOURCES = name('Resources');
const ROTATE = name('Rotate');

/**
 * What goes along with a page: the entries of the standard (ISO 32000-2, table 31) that say what it shows, how it is
 * printed and what it does on the screen. How far it is turned and what annotations it has are put in order on their own.
 *
 * Everything else stays behind, also what some program or a later standard may add, because nobody can say what is in it.
 * Of the entries in that table these are
 * - what a program keeps for itself (`PieceInfo`, `LastModified`). On the first page that Illustrator saves hangs its whole
 *   document, with all of the pages;
 * - what is about the page and not on it: files attached to it (`AF`), a description (`Metadata`), a small picture that may
 *   be older than the page itself (`Thumb`), the website it was made from (`ID`, `PZ`), the name of the hidden page it was
 *   made from (`TemplateInstantiated`), the colours in which an editor shows its edges (`BoxColorInfo`);
 * - what goes through the whole document and leads to other pages: articles (`B`), the structure for screen readers
 *   (`StructParents`), the parts of a print run (`DPart`), the plates that one sheet is printed from (`SeparationInfo`).
 */
const TAKEN = [
  RESOURCES, ...[
    'Contents', 'Group',
    // How large the sheet is, what of it is shown and where it is cut.
    'MediaBox', 'CropBox', 'BleedBox', 'TrimBox', 'ArtBox', 'UserUnit',
    // The press that its colours are meant for.
    'OutputIntents',
    // In what order one goes from field to field, and what a form does when the page is opened.
    'Tabs', 'AA',
    // In a presentation: how long the page stays, how it comes in, and what appears on it step by step.
    'Dur', 'Trans', 'PresSteps',
    // The scale of a plan or a map, for measuring on it.
    'VP',
  ].map(name),
];
const INHERITED = new Set([RESOURCES, ...['MediaBox', 'CropBox'].map(name)]);

// ------------------------------------------------------------------- rotation

/**
 * How far pdf.js turns the page: by 0, 90, 180 or 270. A file may ask for something that is not allowed, and readers make
 * different things of that: 45 is a quarter turn to Preview on a Mac, and none to pdf.js. The new file is to look the way
 * the person saw the page, so this follows pdf.js. The entry nearest to the page counts, even an empty one, and whatever
 * is not a whole number of quarters is no turn.
 */
function shownRotation(page: PDFPageLeaf): number {
  let nearest: PDFObject | undefined;
  page.ascend((node) => (nearest ??= node.get(ROTATE, true)));
  const angle = numberIn(page.context.lookup(nearest));
  return angle % 90 === 0 ? ((angle % 360) + 360) % 360 : 0;
}

/** To JavaScript, and so to pdf.js, a number written as a text or alone in a list is a number too. */
function numberIn(value: PDFObject | undefined): number {
  if (value instanceof PDFNumber) return value.asNumber();
  if (value instanceof PDFString || value instanceof PDFHexString) return Number(new TextDecoder('latin1').decode(value.asBytes()));
  return value instanceof PDFArray && value.size() === 1 ? numberIn(value.get(0)) : NaN;
}

// ---------------------------------------------------------------- annotations

function keepAnnotations(
  doc: PDFDocument, page: PDFPageLeaf, targets: ReadonlyMap<PDFRef, PDFRef>, destinations: ReadonlyMap<string, PDFObject>, fields: Set<PDFRef>,
): PDFRef[] {
  const kept: PDFRef[] = [];
  for (const entry of page.Annots()?.asArray() ?? []) {
    const dict = doc.context.lookup(entry);
    if (!(dict instanceof PDFDict)) continue;
    const ref = entry instanceof PDFRef ? entry : doc.context.register(dict);
    const kind = dict.lookup(name('Subtype'));

    if (kind === name('Link') && !fixLink(doc, dict, targets, destinations)) continue;
    if (kind === name('Widget')) {
      if (inherited(dict, 'FT') === name('Sig') && inherited(dict, 'V')) {
        // A digital signature covers the whole original file, so here it can only be broken.
        // What it looks like stays, as a plain picture.
        if (!dict.has(name('AP'))) continue;
        dict.set(name('Subtype'), name('Stamp'));
        for (const key of ['Parent', 'FT', 'T', 'V', 'Lock', 'SV', 'MK']) dict.delete(name(key));
      } else {
        fields.add(ref);
      }
    }
    kept.push(ref);
  }
  return kept;
}

/**
 * Every annotation and every form field of the document. Those of the pages
 * that stay behind are not listed anywhere in the new file, but a button on a
 * chosen page may still point at them, to clear them or to send what they hold.
 */
function annotationsAndFields(doc: PDFDocument): Set<PDFRef> {
  const found = new Set<PDFRef>();
  const open: PDFObject[] = doc.getPages().flatMap((page) => page.node.Annots()?.asArray() ?? []);
  const form = doc.catalog.lookup(name('AcroForm'));
  const fields = form instanceof PDFDict && form.lookup(name('Fields'));
  if (fields instanceof PDFArray) open.push(...fields.asArray());
  for (let ref = open.pop(); ref; ref = open.pop()) {
    if (!(ref instanceof PDFRef) || found.has(ref)) continue;
    const dict = doc.context.lookup(ref);
    if (!(dict instanceof PDFDict)) continue;
    found.add(ref);
    // The fields above a widget, and those below a field.
    const parent = dict.get(name('Parent'));
    const kids = dict.lookup(name('Kids'));
    if (parent) open.push(parent);
    if (kids instanceof PDFArray) open.push(...kids.asArray());
  }
  return found;
}

/** Points a link inside the document straight at its page. False if that page was left out. */
function fixLink(doc: PDFDocument, link: PDFDict, targets: ReadonlyMap<PDFRef, PDFRef>, destinations: ReadonlyMap<string, PDFObject>): boolean {
  const action = link.lookup(name('A'));
  const jumps = action instanceof PDFDict && action.lookup(name('S')) === name('GoTo');
  let destination = link.lookup(name('Dest')) ?? (jumps ? action.lookup(name('D')) : undefined);
  if (!destination) return true; // A web address or something else.
  if (destination instanceof PDFName || destination instanceof PDFString || destination instanceof PDFHexString) {
    destination = destinations.get(destination.decodeText());
  }
  if (destination instanceof PDFDict) destination = destination.lookup(name('D'));
  if (!(destination instanceof PDFArray) || destination.size() === 0) return false;

  let page = destination.get(0);
  if (page instanceof PDFNumber) page = doc.getPages()[page.asNumber()]?.ref ?? page;
  if (!(page instanceof PDFRef) || !targets.has(page)) return false;
  link.set(name('Dest'), doc.context.obj([page, ...destination.asArray().slice(1)]));
  if (jumps) link.delete(name('A'));
  return true;
}

/** Named places in the document, which links often use instead of pages. */
function readDestinations(doc: PDFDocument): Map<string, PDFObject> {
  const found = new Map<string, PDFObject>();
  const old = doc.catalog.lookup(name('Dests'));
  if (old instanceof PDFDict) for (const key of old.keys()) found.set(key.decodeText(), old.lookup(key)!);

  const names = doc.catalog.lookup(name('Names'));
  const open: PDFObject[] = [];
  const seen = new Set<PDFObject>();
  const root = names instanceof PDFDict && names.lookup(name('Dests'));
  if (root) open.push(root);
  for (let node = open.pop(); node; node = open.pop()) {
    if (!(node instanceof PDFDict) || seen.has(node)) continue;
    seen.add(node);
    const kids = node.lookup(name('Kids'));
    if (kids instanceof PDFArray) for (let index = 0; index < kids.size(); index++) open.push(kids.lookup(index)!);
    const pairs = node.lookup(name('Names'));
    if (!(pairs instanceof PDFArray)) continue;
    for (let index = 0; index + 1 < pairs.size(); index += 2) {
      const key = pairs.lookup(index);
      const value = pairs.lookup(index + 1);
      if ((key instanceof PDFString || key instanceof PDFHexString) && value) found.set(key.decodeText(), value);
    }
  }
  return found;
}

// ---------------------------------------------------------------- form fields

/** Cuts from the field tree everything without a widget on a chosen page. Returns the top fields left. */
function pruneFields(doc: PDFDocument, widgets: ReadonlySet<PDFRef>): PDFRef[] {
  const { context } = doc;
  const roots = new Set<PDFRef>();
  for (const widget of widgets) {
    let ref = widget;
    for (let level = 0; level < 50; level++) {
      const parent = (context.lookup(ref) as PDFDict).get(name('Parent'));
      if (!(parent instanceof PDFRef) || !(context.lookup(parent) instanceof PDFDict)) break;
      ref = parent;
    }
    roots.add(ref);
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
    (field as PDFDict).set(name('Kids'), context.obj(kept));
    return kept.length > 0;
  };
  return [...roots].filter(prune);
}

/** Keeps forms fillable. Fields with the same name in two files must not become one field. */
class FormMerger {
  private readonly fields: PDFRef[] = [];
  private readonly names = new Set<string>();
  private readonly resources: PDFDict;
  private needAppearances = false;

  constructor(private readonly result: PDFDocument) {
    this.resources = result.context.obj({});
  }

  add(doc: PDFDocument, copier: Copier, roots: PDFRef[]): void {
    if (roots.length === 0) return;
    const form = doc.catalog.lookup(name('AcroForm'));
    const settings = form instanceof PDFDict ? form : doc.context.obj({});

    for (const root of roots) {
      const ref = copier.copy(root) as PDFRef;
      const field = this.result.context.lookup(ref, PDFDict);
      // Settings for the whole form move to its fields, since the other file has its own.
      for (const key of [name('DA'), name('Q')]) {
        const value = settings.get(key);
        if (value && !field.has(key)) field.set(key, copier.copy(value));
      }
      const title = field.lookup(name('T'));
      if (title instanceof PDFString || title instanceof PDFHexString) {
        const original = title.decodeText();
        let unique = original;
        for (let count = 2; this.names.has(unique); count++) unique = `${original}_${count}`;
        this.names.add(unique);
        if (unique !== original) field.set(name('T'), PDFHexString.fromText(unique));
      }
      this.fields.push(ref);
    }

    this.needAppearances ||= String(settings.lookup(name('NeedAppearances'))) === 'true';
    const resources = settings.lookup(name('DR'));
    if (!(resources instanceof PDFDict)) return;
    for (const category of resources.keys()) {
      const entries = resources.lookup(category);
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

// --------------------------------------------------------------------- layers

interface Layers {
  all: PDFObject[];
  off: PDFObject[];
}

/**
 * Without this list readers would show layers that are switched off in the
 * original. Only the layers that the copied pages are drawn on are listed:
 * the name of a layer says what is on it, also when its pages were deleted.
 */
function copyLayers(doc: PDFDocument, copier: Copier, layers: Layers): void {
  const properties = doc.catalog.lookup(name('OCProperties'));
  if (!(properties instanceof PDFDict)) return;
  const refs = (owner: PDFObject | undefined, key: string) => {
    const list = owner instanceof PDFDict && owner.lookup(name(key));
    return list instanceof PDFArray ? list.asArray().filter((item) => item instanceof PDFRef) : [];
  };
  const all = refs(properties, 'OCGs');
  const settings = properties.lookup(name('D'));
  const on = refs(settings, 'ON');
  const startsOff = settings instanceof PDFDict && settings.lookup(name('BaseState')) === name('OFF');
  const off = new Set(startsOff ? all.filter((layer) => !on.includes(layer)) : refs(settings, 'OFF'));
  for (const layer of new Set(all)) {
    const copy = copier.copyOf(layer);
    if (!copy) continue;
    layers.all.push(copy);
    if (off.has(layer)) layers.off.push(copy);
  }
}

function addLayers(result: PDFDocument, { all, off }: Layers): void {
  if (all.length === 0) return;
  result.catalog.set(name('OCProperties'), result.context.obj({ OCGs: all, D: { Order: all, OFF: off } }));
}
