import {
  AcroButtonFlags, PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, type PDFDocument, type PDFObject,
} from '@cantoo/pdf-lib';
import { dropOddName } from '../odd-form.ts';
import type { Copier } from './copier.ts';
import { inherited } from './duplicate.ts';
import { FreeNames, textIn } from './names.ts';

const name = PDFName.of;

/** Cuts from the field tree everything without a widget on a chosen page. Returns the top fields left. */
export function pruneFields(doc: PDFDocument, widgets: ReadonlySet<PDFRef>): PDFRef[] {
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
export class FormMerger {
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
