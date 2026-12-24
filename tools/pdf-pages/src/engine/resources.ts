import { decodePDFRawStream, PDFArray, PDFDict, PDFName, PDFRawStream, type PDFObject, type PDFPageLeaf } from '@cantoo/pdf-lib';

const name = PDFName.of;

/**
 * The kinds of resources that content asks for by name, and from nowhere else.
 * Colour spaces are not among them: some stand in for others without being
 * named, and an image may name one from its own description.
 */
const BY_NAME = new Set(['XObject', 'Font', 'ExtGState', 'Pattern', 'Shading', 'Properties'].map(name));
/** The kinds that can hold drawing commands of their own. */
const DRAWN = ['XObject', 'Font', 'Pattern'].map(name);

/**
 * The page's resources without those that nothing on the page asks for. Many
 * programs give every page of a file the same list, and a page that is kept
 * would then carry the pictures of all the pages that were deleted.
 *
 * Undefined when nothing can be left out, or when the content cannot be read
 * and the list has to stay whole.
 */
export function usedResources(page: PDFPageLeaf): PDFDict | undefined {
  const resources = page.Resources();
  if (!resources) return undefined;
  try {
    const used = usedNames(page, resources);
    const { context } = page;
    const result = context.obj({});
    let dropped = false;
    for (const [kind, value] of resources.entries()) {
      const entries = BY_NAME.has(kind) ? context.lookup(value) : undefined;
      if (!(entries instanceof PDFDict)) {
        result.set(kind, value);
        continue;
      }
      const kept = context.obj({});
      for (const [key, target] of entries.entries()) {
        if (used.has(key.decodeText())) kept.set(key, target);
        else dropped = true;
      }
      result.set(kind, kept);
    }
    return dropped ? result : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Every name written in the page's content, and in the content of whatever
 * that leads to. This is more than the names that are asked for, and never
 * fewer: what is written in a text or inside an inline picture counts too.
 */
function usedNames(page: PDFPageLeaf, resources: PDFDict): Set<string> {
  const { context } = page;
  const used = new Set<string>();
  const read = new Set<PDFObject>();
  const add = (stream: PDFObject | undefined) => {
    if (!stream || read.has(stream)) return;
    read.add(stream);
    if (!(stream instanceof PDFRawStream)) throw new Error('This content cannot be read');
    for (const found of namesIn(decodePDFRawStream(stream).decode())) used.add(found);
  };

  const contents = page.Contents();
  if (contents instanceof PDFArray) for (let index = 0; index < contents.size(); index++) add(contents.lookup(index));
  else add(contents);

  // A drawing kept in the file, a font made of drawings and a pattern have content too. With no
  // resources of their own they use the page's, and some readers turn to the page for whatever
  // theirs lack. So the names they write count for the page as well.
  const lists = new Set([resources]);
  for (let before = -1; before !== read.size + lists.size;) {
    before = read.size + lists.size;
    for (const list of [...lists]) {
      for (const kind of DRAWN) {
        const entries = list.lookup(kind);
        if (!(entries instanceof PDFDict)) continue;
        for (const [key, value] of entries.entries()) {
          if (!used.has(key.decodeText())) continue;
          const object = context.lookup(value);
          const dict = object instanceof PDFRawStream ? object.dict : object;
          if (!(dict instanceof PDFDict)) continue;
          for (const stream of drawings(kind, object, dict)) add(stream);
          const own = dict.lookup(name('Resources'));
          if (own instanceof PDFDict) lists.add(own);
        }
      }
    }
  }
  return used;
}

function drawings(kind: PDFName, object: PDFObject | undefined, dict: PDFDict): (PDFObject | undefined)[] {
  if (kind === name('Font')) {
    const glyphs = dict.lookup(name('CharProcs'));
    return glyphs instanceof PDFDict ? glyphs.keys().map((glyph) => glyphs.lookup(glyph)) : [];
  }
  if (!(object instanceof PDFRawStream)) return [];
  // A picture is a stream as well, but of pixels.
  return kind === name('Pattern') || dict.lookup(name('Subtype')) === name('Form') ? [object] : [];
}

const SLASH = 0x2f;
/** A name ends at white space or at one of ( ) < > [ ] { } / % */
const ENDS_NAME = new Set([0, 9, 10, 12, 13, 32, 0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, SLASH, 0x25]);
const fromHex = (_: string, hex: string) => String.fromCharCode(parseInt(hex, 16));

function* namesIn(bytes: Uint8Array): Generator<string> {
  for (let index = 0; index < bytes.length; index++) {
    if (bytes[index] !== SLASH) continue;
    let written = '';
    while (++index < bytes.length && !ENDS_NAME.has(bytes[index]!)) written += String.fromCharCode(bytes[index]!);
    index--; // What ended this name may begin the next.
    // The library reads the #41 way of writing a character twice over, so its names can only be matched the same way.
    yield written.replace(/#([0-9A-Fa-f]{2})/g, fromHex).replace(/#([0-9A-F]{2})/g, fromHex);
  }
}
