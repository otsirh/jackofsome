import { PDFDict, PDFHexString, PDFName, PDFStream, PDFString, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { asBytes, asText } from '../bytes.ts';
import { nameOf } from '../content.ts';
import { areAlike } from '../same.ts';
import type { Copier } from './copier.ts';
import { inherited } from './duplicate.ts';
import { FreeNames } from './names.ts';
import { allLooksOf } from './resources.ts';

const name = PDFName.of;
const STYLE = name('DA');
const asDict = (object: PDFObject | undefined): PDFDict | undefined => (object instanceof PDFDict ? object : undefined);

/** Which list the name is from that stands before a command. What else there is in such commands has no name. */
const LIST_OF: Record<string, PDFName> = { Tf: name('Font'), cs: name('ColorSpace'), CS: name('ColorSpace') };
const NAMED = /\/([^\s\0()<>[\]{}/%]*)((?:[\s\0]+[-+.\d]+)?[\s\0]+)(Tf|cs|CS)(?![^\s\0()<>[\]{}/%])/g;

/** Something from a file, or nothing at all, and the name that it has in the new one. */
interface Listed {
  own: PDFName;
  thing: PDFObject | undefined;
}

/**
 * The lists of what the fields of a form are filled in with: fonts, and seldom something else. A field says it by a name, such as
 * F1, and programs give the same names to different fonts. So one that is taken by another font gets a number, and the fields say
 * that. The same font stays one.
 */
export class FormLists {
  readonly lists: PDFDict;
  private readonly kinds = new Map<PDFName, { names: FreeNames; byWanted: Map<PDFName, Listed[]> }>();

  constructor(private readonly result: PDFDocument) {
    this.lists = result.context.obj({});
  }

  /** Adds the lists of the form of one file. `fields` are its fields, and the notes beside them, as they were copied. */
  add(lists: PDFDict | undefined, copier: Copier, fields: ReadonlySet<PDFDict>): void {
    const names = new Map<PDFName, Map<PDFName, PDFName>>();
    for (const kind of lists?.keys() ?? []) {
      const list = asDict(lists!.lookup(kind));
      if (list) names.set(kind, new Map(list.entries().map(([wanted, thing]) => [wanted, this.nameFor(kind, wanted, copier.copy(thing))])));
    }
    /** What there is in the lists of how the fields look now. */
    const inLooks = new Set<PDFObject>();
    for (const look of [...fields].flatMap(allLooksOf)) {
      const own = look instanceof PDFStream ? asDict(look.dict.lookup(name('Resources'))) : undefined;
      for (const kind of own?.values() ?? []) for (const wanted of asDict(own!.context.lookup(kind))?.keys() ?? []) inLooks.add(wanted);
    }
    for (const field of fields) {
      const style = field.lookup(STYLE);
      if (!(style instanceof PDFString || style instanceof PDFHexString)) continue;
      const said = asText(style.asBytes());
      const says = said.replace(NAMED, (all, written: string, between: string, command: string) => {
        const [kind, wanted] = [LIST_OF[command]!, nameOf(written)];
        let own = names.get(kind)?.get(wanted);
        // What its form does not have, readers take from how the field looks now, or else some font of their own. It must not be one of another file.
        if (!own && !inLooks.has(wanted)) own = this.nameFor(kind, wanted, undefined);
        if (!own || own === wanted) return all;
        // A field may have lists of its own.
        const list = asDict(asDict(inherited(field, 'DR'))?.lookup(kind));
        const thing = list?.get(wanted);
        if (thing) list!.set(own, thing);
        return `${own}${between}${command}`;
      });
      if (says !== said) field.set(STYLE, PDFHexString.fromBytes(asBytes(says)));
    }
  }

  private nameFor(kind: PDFName, wanted: PDFName, thing: PDFObject | undefined): PDFName {
    const { context } = this.result;
    const { names, byWanted } = this.kinds.get(kind) ?? { names: new FreeNames(), byWanted: new Map<PDFName, Listed[]>() };
    this.kinds.set(kind, { names, byWanted });
    const listed = byWanted.get(wanted) ?? [];
    byWanted.set(wanted, listed);
    const known = listed.find((one) => areAlike(context, one.thing, thing));
    if (known) return known.own;
    const own = name(names.take(wanted.toString().slice(1)));
    listed.push({ own, thing });
    if (thing) {
      if (!this.lists.has(kind)) this.lists.set(kind, context.obj({}));
      this.lists.lookup(kind, PDFDict).set(own, thing);
    }
    return own;
  }
}
