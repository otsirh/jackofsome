import { PDFDict, PDFName, PDFRawStream } from '@cantoo/pdf-lib';
import { replaceIn } from '../content.ts';

const name = PDFName.of;
/** The commands that take a name, and the list among the resources in which they look it up. */
export const LISTS: ReadonlyMap<string, PDFName> = new Map(Object.entries({
  Tf: 'Font', Do: 'XObject', gs: 'ExtGState', scn: 'Pattern', SCN: 'Pattern', sh: 'Shading',
}).map(([command, list]) => [command, name(list)]));

/** A name that is written in a content, from behind its slash, and one of the lists in which it is looked up, if there is any. */
interface Place {
  from: number;
  to: number;
  key: PDFName;
  list?: PDFDict;
}

/** Lists that have to call a thing by the same name, because something is drawn with each of them. Some names are looked up in none. */
interface Group {
  readonly lists: Set<PDFDict | undefined>;
  /** What is called how from now on, in the order in which it comes up. */
  readonly names: Map<PDFName, PDFName>;
  /** Set if something else may ask for what is in there. Then it is called as before. */
  isFixed: boolean;
}

/**
 * What the contents of pages call the fonts, drawings, patterns and the like in their lists of resources.
 *
 * Many programs take the number of an object for that, or count them as they come up, and so the names on a page tell of the
 * pages before it. Chrome divides a font with many letters into parts of 255 and has only those that are needed. Which number
 * each of them has then says from which part the first letter of the document was, and from how many others there were some.
 */
export class Names {
  private readonly resources = new Set<PDFDict>();
  private readonly groups = new Map<PDFDict | undefined, Group>();
  private readonly places = new Map<PDFRawStream, Map<number, Place>>();

  /** Something is drawn with these resources. */
  see(resources: PDFDict[]): void {
    for (const one of resources) this.resources.add(one);
  }

  /** A content asks for this name, in these lists one after the other, up to the one that has it. The ones before must not have it by its new name either. */
  ask(content: PDFRawStream, { from, to, key }: Omit<Place, 'list'>, lists: PDFDict[]): void {
    const places = this.places.get(content) ?? new Map<number, Place>();
    this.places.set(content, places);
    const known = places.get(from);
    const [list, ...others] = known ? [known.list, ...lists] : lists;
    places.set(from, { from, to, key, list });
    for (const other of others) this.join(this.groupOf(list), this.groupOf(other));
  }

  /** Everything in these resources is called as before. */
  keep(resources: PDFDict): void {
    for (const kind of LISTS.values()) {
      const list = resources.lookup(kind);
      if (list instanceof PDFDict) this.groupOf(list).isFixed = true;
    }
  }

  private groupOf(list: PDFDict | undefined): Group {
    // In a damaged file it may be anything, such as one of the fonts itself. That has to stay one.
    const group = this.groups.get(list) ?? { lists: new Set([list]), names: new Map(), isFixed: list?.has(name('Type')) ?? false };
    this.groups.set(list, group);
    return group;
  }

  private join(group: Group, other: Group): void {
    if (group === other) return;
    group.isFixed ||= other.isFixed;
    for (const list of other.lists) {
      group.lists.add(list);
      this.groups.set(list, group);
    }
  }

  /**
   * Numbers all of it by what the pages ask for, and puts it into its lists in that order. What they do not ask for does not stay
   * there. Nothing is called like something in another list: pdf.js, and with it Firefox, would take the `R1` of a drawing for
   * that of the page around it, and read a name in there as some other letters (`lookUpFonts`).
   */
  renew(): void {
    const taken = new Set([...this.groups.values()].flatMap(({ lists, isFixed }) => (isFixed ? [...lists].flatMap((list) => list?.keys() ?? []) : [])));
    let last = 0;
    const next = () => {
      do last++; while (taken.has(name(`R${last}`)));
      return name(`R${last}`);
    };
    for (const [content, places] of this.places) {
      const made = [...places.values()].flatMap(({ from, to, key, list }) => {
        const { names, isFixed } = this.groupOf(list);
        if (isFixed) return [];
        if (!names.has(key)) names.set(key, next());
        return [{ from, to, bytes: names.get(key)!.asBytes() }];
      });
      if (made.length > 0) replaceIn(content, made);
    }
    for (const { lists, names, isFixed } of new Set(this.groups.values())) for (const list of isFixed ? [] : lists) {
      if (!list) continue;
      const entries = [...names].flatMap(([key, next]) => (list.has(key) ? [[next, list.get(key)!] as const] : []));
      for (const key of list.keys()) list.delete(key);
      for (const [key, thing] of entries) {
        list.set(key, thing);
        // Some fonts and pictures say themselves what they are called. Nobody goes by that.
        const own = list.lookup(key);
        (own instanceof PDFRawStream ? own.dict : own instanceof PDFDict ? own : undefined)?.delete(name('Name'));
      }
    }
    for (const resources of this.resources) for (const kind of LISTS.values()) {
      const list = resources.lookup(kind);
      if (list instanceof PDFDict && !this.groups.has(list)) resources.delete(kind);
    }
  }
}
