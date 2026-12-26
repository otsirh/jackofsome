import { PDFArray, PDFDict, PDFInvalidObject, PDFName, PDFStream, type PDFPageLeaf } from '@cantoo/pdf-lib';
import { Commands, isSpace, joined, unpacked } from '@jackofsome/pdf/content';

const CONTENTS = PDFName.of('Contents');
const RESOURCES = PDFName.of('Resources');
/** Where pdf-lib puts the names of what it draws, and the command that asks for something in there. */
const DRAWN_WITH = [['Font', 'Tf'], ['XObject', 'Do'], ['ExtGState', 'gs']].map(([kind, command]) => ({ kind: PDFName.of(kind!), command: command! }));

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

  let content: Uint8Array | undefined;
  try {
    content = joined(parts.map((part) => unpacked(context.lookup(part), { upToDamage: true })));
  } catch {
    // It is packed in a way pdf-lib does not know. All that can be done is to take it for well made.
  }
  const settled = content && closed(content);
  if (settled !== content) page.set(CONTENTS, context.obj([context.register(context.flateStream(settled!))]));

  const resources = context.lookup(page.getInheritableAttribute(RESOURCES));
  const listIn = (kind: PDFName) => (resources instanceof PDFDict ? resources.lookup(kind) : resources);
  const wrong = DRAWN_WITH.filter(({ kind }) => listIn(kind) && !(listIn(kind) instanceof PDFDict));
  if (wrong.length === 0) return;
  // pdf.js gives up on a content where it asks for something in a list that is none, and at once if there is no telling
  // what is in the list. What comes after that nobody has seen, and with a list of its own the page would show it.
  const written = new TextDecoder('latin1').decode(settled);
  if (wrong.some(({ kind, command }) => listIn(kind) instanceof PDFInvalidObject || written.includes(command))) return enclose(page, settled);
  // Some programs write `/Font []` when there is none, and nothing asks for one.
  const own = resources instanceof PDFDict ? resources.clone(context) : context.obj({});
  for (const { kind } of wrong) own.delete(kind);
  page.set(RESOURCES, own);
}

/**
 * Puts all that the page draws into a drawing of its own, with everything that it is drawn with. Whatever goes wrong in
 * there ends there, as it did before, and what is drawn after it has lists to be named in.
 */
function enclose(page: PDFPageLeaf, content: Uint8Array | undefined): void {
  if (!content) throw new Error('Nobody can tell what this page draws');
  const { context } = page;
  const drawing = context.flateStream(content, {
    Type: 'XObject', Subtype: 'Form', Resources: page.getInheritableAttribute(RESOURCES)!,
    // Nothing is cut off here. That is up to the page.
    BBox: [-32768, -32768, 32767, 32767],
  });
  page.set(RESOURCES, context.obj({ XObject: { Page: context.register(drawing) } }));
  page.set(CONTENTS, context.obj([context.register(context.flateStream('/Page Do'))]));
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
