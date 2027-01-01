import {
  AcroButtonFlags, PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFPage, PDFPageLeaf, PDFRawStream, PDFRef, PDFStream,
  type PDFDocument, type PDFObject,
} from '@cantoo/pdf-lib';
import { dropOddName } from '../odd-form.ts';
import { actionsOn } from './actions.ts';
import { Copier } from './copier.ts';
import { contentsOf, isPage, isPicture, notesOf } from './drawn.ts';
import { duplicate, inherited } from './duplicate.ts';
import { FreeNames, placeOf, placesIn, textIn } from './names.ts';
import { allLooksOf, UsedResources, withParents } from './resources.ts';
import { onPicture, shownRotation, turned, viewIn } from './views.ts';

const name = PDFName.of;
const TYPE = name('Type');
const [PAGE, PAGES, CATALOG, STRUCTURE, ELEMENT] = [name('Page'), name('Pages'), name('Catalog'), name('StructTreeRoot'), name('StructElem')];

/**
 * Copies chosen pages of other documents into a new one, each with what it
 * shows and nothing else. Whatever belongs to a page that was not chosen stays
 * behind, however the chosen pages are tied to it: by a link, a form field, a
 * button, or a list of resources that all the pages share.
 */
export class PageCopier {
  private readonly forms: FormMerger;
  private readonly layers: Layers = { all: [], off: [] };
  private readonly languages: Language[] = [];
  /** The pages that something may lead to, and how far each was turned when the places on it were written down. */
  private readonly reached = new Map<PDFObject, { page: PDFPage; rotation: number }>();
  /** Copied pages whose content could not be read. They came with their whole list of resources, used or not. */
  readonly unread: PDFPage[] = [];

  constructor(private readonly result: PDFDocument) {
    this.forms = new FormMerger(result);
  }

  /**
   * The chosen pages of `doc`, for the caller to add in whatever order, each turned the way pdf.js shows it.
   * `doc` is taken apart on the way and is of no use afterwards.
   * `standIns` are pages already in the new document that take the place of others, each a picture of one: links to those
   * lead to them.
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
    const pictures = new Map<PDFObject, PDFPage>();
    for (const [index, page] of standIns) {
      const replaced = all[index];
      if (!replaced || targets.has(replaced.ref)) continue;
      targets.set(replaced.ref, page.ref);
      pictures.set(replaced.ref, page);
    }
    const placeFor = straightPlaces(doc, pictures);
    const fields = new Set<PDFRef>();

    // First everything is put in order in the source, which is thrown away
    // afterwards, so that copying does not reach for anything that must stay behind.
    const elsewhere = ownedElsewhere(doc);
    const leftOut = new Set<PDFObject>([...elsewhere.notes, ...elsewhere.others]);
    const annotations = chosen.map((page) => keepAnnotations(doc, page.node, targets, placeFor, fields, elsewhere.others));
    // What is kept comes along, with the fields it hangs on. In a damaged file a page or a bookmark may be where such a field
    // should be. That one stays behind, and nothing hangs on it any more.
    for (const kept of annotations.flat()) {
      let ref: PDFObject | undefined = kept;
      for (let level = 0; ref instanceof PDFRef && level < 50; level++) {
        const dict: PDFObject | undefined = doc.context.lookup(ref);
        if (!(dict instanceof PDFDict)) break;
        leftOut.delete(dict);
        const above = dict.lookup(name('Parent'));
        if (above && elsewhere.others.has(above)) dict.delete(name('Parent'));
        ref = dict.get(name('Parent'));
      }
    }
    const roots = pruneFields(doc, fields);
    // What no page asks for must not be reached at all. A field leads to its boxes on other pages, so all of
    // the lists are cut down before anything is copied.
    const form = doc.catalog.lookup(name('AcroForm'));
    const used = new UsedResources(roots.length > 0 && form instanceof PDFDict ? form : undefined);
    const notes = annotations.map((refs) => refs.map((ref) => doc.context.lookup(ref, PDFDict)));
    const uses = chosen.map((page, position) => used.on(page.node, notes[position]!));
    used.cut();
    // Whatever else leads to something that is drawn or written, it comes along only with a page that shows it.
    const drawn = new Set(uses.flatMap(({ objects }) => [...objects]));
    const written = new Set(notes.flat().flatMap(withParents).flatMap(textsOf));
    for (const drawing of elsewhere.drawings) if (!drawn.has(drawing)) leftOut.add(drawing);
    for (const text of elsewhere.texts) if (!drawn.has(text) && !written.has(text)) leftOut.add(text);
    const layers = layersIn(doc).map((layer) => doc.context.lookup(layer));
    if (layers.length > 0) {
      const drawnOn = layersOf([...notes.flat(), ...drawn]);
      // A button may switch layers that nothing is drawn on but what stays behind.
      for (const layer of layers) if (isLayer(layer) && !drawnOn.has(layer)) leftOut.add(layer);
      // In a damaged file a layer may be something else as well, a note of another page or a bookmark. Without the layer, what
      // is hidden on it would be there to see. So it comes along as a layer, and as nothing else.
      for (const one of drawnOn) {
        if (!(one instanceof PDFDict) || !leftOut.has(one) || !LAYERS.has(one.lookup(TYPE))) continue;
        for (const key of one.keys()) if (!OF_LAYER.has(key)) one.delete(key);
        leftOut.delete(one);
      }
    }
    const copier = new Copier(doc.context, result.context, targets, leftOut);

    const copies = chosen.map((page, position) => {
      const leaf = PDFPageLeaf.fromMapWithContext(new Map([[name('Type'), name('Page')]]), result.context);
      const ref = targets.get(page.ref)!;
      const copy = PDFPage.of(leaf, ref, result);
      const { resources, isRead } = uses[position]!;
      if (!isRead) this.unread.push(copy);
      if (resources) leaf.set(RESOURCES, copier.copy(resources, RESOURCES));
      leaf.set(ROTATE, PDFNumber.of(shownRotation(page.node)));
      for (const key of TAKEN) {
        const value = INHERITED.has(key) ? page.node.getInheritableAttribute(key) : page.node.get(key);
        if (value) leaf.set(key, copier.copy(value, key));
      }
      if (annotations[position]!.length > 0) leaf.set(name('Annots'), copier.copy(doc.context.obj(annotations[position]!)));
      result.context.assign(ref, leaf);
      return copy;
    });

    for (const page of [...copies, ...pictures.values()]) this.reached.set(page.ref, { page, rotation: page.getRotation().angle });
    this.forms.add(doc, copier, roots);
    copyLayers(doc, copier, this.layers);
    this.languages.push(languageOf(doc));
    return copies;
  }

  /** The forms and the layers of all that was copied, and its language. Once, after the last document, when every page is turned the way it stays. */
  finish(): void {
    this.followTurns();
    this.forms.finish();
    addLayers(this.result, this.layers);
    addLanguage(this.result, this.languages);
  }

  /** What leads to a page that was turned since shows the same of it as before. */
  private followTurns(): void {
    const reached = [...this.reached.values()];
    if (reached.every(({ page, rotation }) => page.getRotation().angle === rotation)) return;
    for (const note of reached.flatMap(({ page }) => notesOf(page.node))) {
      for (const [owner, key] of [[note, DEST] as const, ...Array.from(actionsOn(note), (action) => [action, PLACE] as const)]) {
        const place = owner.lookup(key);
        const target = place instanceof PDFArray && this.reached.get(place.get(0));
        if (target) owner.set(key, this.result.context.obj([target.page.ref, ...turned(viewIn(place), target.page, target.rotation)]));
      }
    }
  }
}

/** Where a link leads, and where an action does. */
const [DEST, PLACE] = [name('Dest'), name('D')];
const RESOURCES = name('Resources');
const ROTATE = name('Rotate');

/**
 * What goes along with a page: the entries of the standard (ISO 32000-2, table 31) that say what it shows, how it is
 * printed and what it does on the screen. What it draws with, how far it is turned and what annotations it has are put in
 * order on their own.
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
].map(name);
const INHERITED = new Set(['MediaBox', 'CropBox'].map(name));

// ---------------------------------------------------------------- annotations

function keepAnnotations(
  doc: PDFDocument, page: PDFPageLeaf, targets: ReadonlyMap<PDFObject, PDFRef>, placeFor: PlaceFor, fields: Set<PDFRef>, others: ReadonlySet<PDFObject>,
): PDFRef[] {
  const kept: PDFRef[] = [];
  for (const entry of page.Annots()?.asArray() ?? []) {
    const found = doc.context.lookup(entry);
    // Without a place on the page it is no note. In a damaged file it may be a page or a bookmark.
    if (!(found instanceof PDFDict) || (others.has(found) && !found.has(name('Rect')))) continue;
    // The list of the pages may have it too. Then a new page takes its place there, and the note goes on as another object.
    const isListed = entry instanceof PDFRef && targets.has(entry);
    const dict = isListed ? found.clone() : found;
    const ref = entry instanceof PDFRef && !isListed ? entry : doc.context.register(dict);
    const kind = dict.lookup(name('Subtype'));

    if (kind === name('Link') && !fixLink(dict, targets, placeFor)) continue;
    for (const action of actionsOn(dict)) {
      if (action.lookup(name('S')) !== name('GoTo')) continue;
      const place = placeFor(action.lookup(PLACE));
      if (place) action.set(PLACE, place);
      else action.delete(PLACE);
    }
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
 * All that belongs to one page or to the whole document, so that no page brings it along because something on it leads
 * there: a button that clears the fields of another page or goes to an article, an answer to a note that was removed. The
 * bookmarks tell of all pages. Those that are to come along are made anew (`bookmarks.ts`).
 *
 * Some of it comes along all the same: the notes and the fields that are kept, with what is written in them, and of all the
 * drawings those that a page draws itself. In a damaged file, or in one made for this, anything may lead to the others: the
 * height of a page, say, to the commands of another one.
 */
function ownedElsewhere(doc: PDFDocument): Record<'notes' | 'drawings' | 'texts', PDFObject[]> & { others: ReadonlySet<PDFObject> } {
  const { catalog, context } = doc;
  const form = catalog.lookup(name('AcroForm'));
  // In a damaged file such a list may lead to a font, or to something else that a page needs. That has none of these entries.
  const having = (dicts: Set<PDFDict>, ...keys: string[]) => [...dicts].filter((dict) => keys.some((key) => dict.has(name(key))));
  // A page may not say that it is one. That it is in the list of the pages is enough.
  const pages = new Set([...reachedFrom(doc, [catalog.get(name('Pages'))], 'Kids')].filter(isPage));
  // Others say what they are, wherever they are: a page may have been taken out of the list and still be in the file.
  const whole: PDFDict[] = [];
  const drawings: PDFObject[] = [];
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (isDrawing(object)) drawings.push(object);
    const type = object instanceof PDFDict && object.lookup(TYPE);
    if (!type) continue;
    if ((type === PAGE || type === PAGES) && isPage(object)) pages.add(object);
    else if (isOfDocument(object, type)) whole.push(object);
  }
  const onPages = (key: string) => [...pages].map((page) => page.get(name(key)));
  // The fields above a note and below another field, and the note that one answers.
  const notes = having(reachedFrom(doc, [form instanceof PDFDict ? form.get(name('Fields')) : undefined, ...onPages('Annots')], 'Parent', 'Kids', 'IRT'), ...OF_NOTE);
  // An article and its parts, which go on from page to page: the first of them, its article, and the parts next to it.
  const articles = reachedFrom(doc, [catalog.get(name('Threads')), ...onPages('B')], 'F', 'T', 'N', 'V');
  const bookmarks = reachedFrom(doc, [catalog.get(name('Outlines'))], 'First', 'Next');
  return {
    notes,
    others: new Set([...pages, ...whole, ...having(articles, 'F', 'R'), ...having(bookmarks, 'Title')]),
    // The commands of a page do not say what they are, and the look of a note may not say it either.
    drawings: [...drawings, ...[...[...pages].flatMap(contentsOf), ...notes.flatMap(allLooksOf)].filter(isStream)],
    texts: notes.flatMap(textsOf),
  };
}

/** What a note or a field has. */
const OF_NOTE = ['Rect', 'FT', 'T', 'Kids', 'Parent', 'V', 'Contents'];

/** What is written in a note or a field, as far as that stands on its own because it is long. */
const textsOf = (note: PDFDict): PDFObject[] => ['Contents', 'RC', 'V', 'DV', 'RV'].map((key) => note.lookup(name(key))).filter(isStream);

const isStream = (object: PDFObject | undefined): object is PDFStream => object instanceof PDFStream;

/** Whether it is there to be shown on a page: a picture, a drawing, a pattern, or a text that is read out in place of what is drawn. */
function isDrawing(object: PDFObject): boolean {
  if (object instanceof PDFRawStream) return isPicture(object) || object.dict.lookup(name('Subtype')) === name('Form') || object.dict.has(name('PatternType'));
  // Whoever wrote a note or a field may have put such a text there as well.
  return object instanceof PDFDict && ['ActualText', 'Alt'].some((key) => textIn(object.lookup(name(key))) !== undefined) && !OF_NOTE.some((key) => object.has(name(key)));
}

/**
 * Whether it tells of all the pages: the document as a whole, or its structure for screen readers, which describes every
 * page, the deleted ones too. In a damaged file something else may say the same of itself, but does not have what they have.
 */
function isOfDocument(dict: PDFDict, type: PDFObject): boolean {
  const has = (...keys: string[]) => keys.some((key) => dict.has(name(key)));
  if (type === CATALOG) return has('Pages');
  if (type === STRUCTURE) return has('K', 'ParentTree');
  return type === ELEMENT && has('S') && has('P', 'Pg', 'K', 'ActualText', 'Alt');
}

/** The dictionaries among these objects and in these lists, and all those that they lead to by any of these entries. */
function reachedFrom({ context }: PDFDocument, open: (PDFObject | undefined)[], ...keys: string[]): Set<PDFDict> {
  const found = new Set<PDFDict>();
  const met = new Set<PDFObject>();
  while (open.length > 0) {
    const next = open.pop();
    if (!next || met.has(next)) continue;
    met.add(next);
    const object = context.lookup(next);
    // One by one, since a list may be longer than what a call takes.
    if (object instanceof PDFArray) for (const part of object.asArray()) open.push(part);
    if (!(object instanceof PDFDict)) continue;
    found.add(object);
    open.push(...keys.map((key) => object.get(name(key))));
  }
  return found;
}

/** Where something in the document leads: to the page itself, and not to a name or a number of it. Nothing if that is no page. */
type PlaceFor = (destination: PDFObject | undefined) => PDFArray | undefined;

/** Of the pages in `pictures` only a picture is kept. There the same is to be seen, in the measures of that. */
function straightPlaces(doc: PDFDocument, pictures: ReadonlyMap<PDFObject, PDFPage>): PlaceFor {
  const places = placesIn(doc);
  const pages = doc.getPages();
  /** Several buttons may share what they do. */
  const straight = new Set<PDFArray>();
  return (destination) => {
    const place = placeOf(destination, places);
    if (!place || straight.has(place)) return place;
    let page: PDFObject | undefined = place.get(0);
    if (page instanceof PDFNumber) page = pages[page.asNumber()]?.ref;
    const leaf = doc.context.lookup(page);
    if (!(page instanceof PDFRef) || !(leaf instanceof PDFPageLeaf)) return undefined;
    const [view, picture] = [viewIn(place), pictures.get(page)];
    const own = doc.context.obj([page, ...(picture ? onPicture(view, leaf, picture) : view)]);
    straight.add(own);
    return own;
  };
}

/** Points a link inside the document straight at its page. False if that page was left out. */
function fixLink(link: PDFDict, targets: ReadonlyMap<PDFObject, PDFRef>, placeFor: PlaceFor): boolean {
  const action = link.lookup(name('A'));
  const jumps = action instanceof PDFDict && action.lookup(name('S')) === name('GoTo');
  const destination = link.lookup(DEST) ?? (jumps ? action.lookup(PLACE) : undefined);
  if (!destination) return true; // A web address or something else.
  const place = placeFor(destination);
  if (!place || !targets.has(place.get(0))) return false;
  link.set(DEST, place);
  if (jumps) link.delete(name('A'));
  return true;
}

// ---------------------------------------------------------------- form fields

/** Cuts from the field tree everything without a widget on a chosen page. Returns the top fields left. */
function pruneFields(doc: PDFDocument, widgets: ReadonlySet<PDFRef>): PDFRef[] {
  const { context } = doc;
  const roots = new Set<PDFRef>();
  for (const widget of widgets) {
    let ref = widget;
    for (let level = 0; level < 50; level++) {
      const field = context.lookup(ref) as PDFDict;
      // The new form lists every field, also one that the old one left out, and nobody minded its name.
      dropOddName(field);
      const parent = field.get(name('Parent'));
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
    if (kept.length < kids.size()) forgetButtons(field as PDFDict, kids, new Set(kept));
    (field as PDFDict).set(name('Kids'), context.obj(kept));
    return kept.length > 0;
  };
  return [...roots].filter(prune);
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

/** Keeps forms fillable. Fields with the same name in two files must not become one field. */
class FormMerger {
  private readonly fields: PDFRef[] = [];
  private readonly names = new FreeNames();
  private readonly resources: PDFDict;
  private needAppearances = false;

  constructor(private readonly result: PDFDocument) {
    this.resources = result.context.obj({});
  }

  add(doc: PDFDocument, copier: Copier, roots: PDFRef[]): void {
    if (roots.length === 0) return;
    const form = doc.catalog.lookup(name('AcroForm'));
    const settings = form instanceof PDFDict ? form : doc.context.obj({});
    /** What the round buttons are called now that are fields by themselves. Only one of those with the same name can be on. */
    const buttons = new Map<string, string>();

    for (const root of roots) {
      const ref = copier.copy(root) as PDFRef;
      const field = this.result.context.lookup(ref, PDFDict);
      // Settings for the whole form move to its fields, since the other file has its own.
      for (const key of [name('DA'), name('Q')]) {
        const value = settings.get(key);
        if (value && !field.has(key)) field.set(key, copier.copy(value));
      }
      const original = textIn(field.lookup(name('T')));
      if (original !== undefined) {
        const known = isRoundButton(field) ? buttons : undefined;
        const unique = known?.get(original) ?? this.names.take(original);
        known?.set(original, unique);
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

/** A layer, and several together. pdf.js goes by nothing else to find out who sees what is drawn on it. */
const LAYERS = new Set<PDFObject | undefined>(['OCG', 'OCMD'].map(name));
/** What these have: a name that readers show, and all that says who sees them. */
const OF_LAYER = new Set(['Type', 'Name', 'Intent', 'Usage', 'OCGs', 'P', 'VE'].map(name));

/** In a damaged file the list of the layers may lead to something else, that a page is drawn with. */
function isLayer(object: PDFObject | undefined): object is PDFDict {
  if (!(object instanceof PDFDict)) return false;
  const type = object.lookup(name('Type'));
  return type ? type === name('OCG') : object.has(name('Name'));
}

/** All the layers of the document. */
function layersIn(doc: PDFDocument): PDFRef[] {
  const properties = doc.catalog.lookup(name('OCProperties'));
  const all = properties instanceof PDFDict && properties.lookup(name('OCGs'));
  return all instanceof PDFArray ? all.asArray().filter((layer) => layer instanceof PDFRef) : [];
}

/**
 * What of all this is drawn on, and the layers among that. Something may be on one layer, or be there
 * by whether all or any of several are.
 */
function layersOf(objects: PDFObject[]): Set<PDFObject | undefined> {
  const found = new Set<PDFObject | undefined>();
  const open: (PDFObject | undefined)[] = objects;
  while (open.length > 0) {
    const object = open.pop();
    if (found.has(object)) continue;
    found.add(object);
    const dict = object instanceof PDFRawStream ? object.dict : object;
    if (dict instanceof PDFDict) open.push(...['OC', 'OCGs', 'VE'].map((key) => dict.lookup(name(key))));
    // One by one, since a list may be longer than what a call takes.
    else if (dict instanceof PDFArray) for (let index = 0; index < dict.size(); index++) open.push(dict.lookup(index));
  }
  return found;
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
  const all = layersIn(doc);
  // pdf.js does without the whole list if one of them is not there, or is something else, and then shows all of the layers.
  if (!all.every((layer) => doc.context.lookup(layer) instanceof PDFDict)) return;
  const settings = properties.lookup(name('D'));
  const on = refs(settings, 'ON');
  const startsOff = settings instanceof PDFDict && settings.lookup(name('BaseState')) === name('OFF');
  const off = new Set([...(startsOff ? all.filter((layer) => !on.includes(layer)) : []), ...refs(settings, 'OFF')]);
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

// ------------------------------------------------------------------- language

/** The language, the letters that it is written with, and where it is spoken, as far as a document says so. */
type Language = (string | undefined)[];

/** `sr-Latn-RS`. Some programs write `bg_BG`. What may follow could be anything, so it is not taken. */
const LANGUAGE = /^([a-z]{2,3})(?:[-_]([a-z]{4}))?(?:[-_]([a-z]{2}|\d{3}))?(?=$|[-_])/i;

/** In which language a document says that it is. A screen reader chooses the voice by that. */
function languageOf({ catalog }: PDFDocument): Language {
  return LANGUAGE.exec(textIn(catalog.lookup(name('Lang'))) ?? '')?.slice(1) ?? [];
}

/** The new document says what all those agree on that say anything: if they are in `en-US` and in `en-GB`, that it is in English. */
function addLanguage(result: PDFDocument, languages: Language[]): void {
  const [language, ...more] = [0, 1, 2].map((part) => {
    const [first, ...others] = languages.flatMap((said) => said[part] ?? []);
    return others.every((other) => other.toLowerCase() === first!.toLowerCase()) ? first : undefined;
  });
  if (language) result.setLanguage([language, ...more].filter(Boolean).join('-'));
}
