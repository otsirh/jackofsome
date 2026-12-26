import { PDFArray, PDFDict, PDFName, PDFStream, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { Commands, isSpace, joined, unpacked } from '@jackofsome/pdf/content';

const CONTENTS = PDFName.of('Contents');
const RESOURCES = PDFName.of('Resources');
/** Where pdf-lib puts the names of what it draws. */
const DRAWN_WITH = ['Font', 'XObject', 'ExtGState'].map((kind) => PDFName.of(kind));

/**
 * Makes a page safe to draw on. pdf-lib puts the content of the page between a q and a Q, so that
 * no transformation, colour or clip of the page is still in force for what is drawn after it. That
 * holds only if the content itself closes all it opens, and closes nothing else. Readers show a
 * page that does not all the same, so nobody notices until something is added to it.
 */
export function settle(page: PDFPageLeaf): void {
  const { context } = page;
  const contents = page.lookup(CONTENTS);
  // A part that is not there is nothing to most readers, but Preview then shows an empty page.
  const parts = (contents instanceof PDFArray ? contents.asArray() : [page.get(CONTENTS)])
    .filter((part) => context.lookup(part) instanceof PDFStream);
  // The list is always a new one. Pages may share theirs, and what is drawn on one would be on all of them.
  page.set(CONTENTS, context.obj(parts));
  // Some programs write `/Font []` when there is none. Readers pass over it, and pdf-lib fails on it.
  const resources = page.Resources();
  const wrong = DRAWN_WITH.filter((kind) => resources?.has(kind) && !(resources.lookup(kind) instanceof PDFDict));
  if (resources && wrong.length > 0) {
    const own = resources.clone(context);
    for (const kind of wrong) own.delete(kind);
    page.set(RESOURCES, own);
  }

  let content: Uint8Array;
  try {
    content = joined(parts.map((part) => unpacked(context.lookup(part), { upToDamage: true })));
  } catch {
    return; // It is packed in a way pdf-lib does not know. All that can be done is to take it for well made.
  }
  const settled = closed(content);
  if (settled !== content) page.set(CONTENTS, context.obj([context.register(context.flateStream(settled))]));
}

/** What ends each thing that a command begins. */
const ENDS: Readonly<Record<string, string>> = { q: 'Q', BT: 'ET', BMC: 'EMC', BDC: 'EMC', BX: 'EX' };
const ENDING: ReadonlySet<string> = new Set(Object.values(ENDS));
/** The commands that add to a path, and those that are done with it, whether they paint it or not. */
const PATH: ReadonlySet<string> = new Set(['m', 'l', 'c', 'v', 'y', 'h', 're', 'W', 'W*']);
const PATH_DONE: ReadonlySet<string> = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n']);

/**
 * The same drawing, with everything that it leaves open closed at the end, and without a Q that has no q. Words that stand
 * together, as in `fQ`, are put apart. pdf.js tells them from each other, but Chrome and Preview take them for one that
 * means nothing. For them the Q would be missing, and what is added would come out under all that the page has set.
 */
export function closed(content: Uint8Array): Uint8Array {
  const commands = new Commands(content);
  /** What will end the things that are open, the first one opened first. */
  const open: string[] = [];
  let inPath = false;
  let result = content;
  for (let command = commands.next(); command; command = commands.next()) {
    const end = ENDS[command];
    if (end) {
      // All but a text may hold another one of their kind.
      if (end !== 'ET' || !open.includes(end)) open.push(end);
    } else if (PATH.has(command)) {
      inPath = true;
    } else if (PATH_DONE.has(command)) {
      inPath = false;
    } else if (ENDING.has(command)) {
      const last = open.lastIndexOf(command);
      if (last >= 0) {
        open.splice(last, 1);
      } else if (command === 'Q') {
        // Readers pass over it. With a q in front of the content it would find something to give back.
        if (result === content) result = content.slice();
        result.fill(0x20, commands.from, commands.to);
      }
    }
  }
  if (inPath) open.push('n');

  // Whatever is written after the last command would become a part of the next one, or swallow it. A
  // small picture without its end does so as well: readers take what is missing from what follows.
  const { from, joints } = commands;
  if (result === content && open.length === 0 && joints.length === 0 && content.subarray(from).every(isSpace)) return content;
  return joined([apart(result.subarray(0, from), joints.filter((at) => at < from)), new TextEncoder().encode(open.reverse().join(' '))]);
}

/** The same content with a line break at each of these places. */
function apart(content: Uint8Array, places: number[]): Uint8Array {
  const result = new Uint8Array(content.length + places.length).fill(10);
  let from = 0;
  places.forEach((to, breaks) => {
    result.set(content.subarray(from, to), from + breaks);
    from = to;
  });
  result.set(content.subarray(from), from + places.length);
  return result;
}
