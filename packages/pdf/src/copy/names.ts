import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString, type PDFObject } from '@cantoo/pdf-lib';

/** A name or a text, whichever way it is written. pdf-lib does not know yet that since PDF 2.0 this may be UTF-8 too. */
export function textIn(object: PDFObject | undefined): string | undefined {
  if (!(object instanceof PDFName || object instanceof PDFString || object instanceof PDFHexString)) return undefined;
  const bytes = object.asBytes();
  return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? new TextDecoder().decode(bytes) : object.decodeText();
}

/**
 * All that a tree of names leads to, in its order, each with its name. The tree may have any number of levels. In a damaged
 * file a name may be missing, and a branch may lead back to where it hangs.
 */
export function* namesIn(tree: PDFObject | undefined): Generator<[name: string | undefined, value: PDFObject]> {
  const open = [tree];
  const seen = new Set<PDFObject>();
  while (open.length > 0) {
    const node = open.pop();
    if (!(node instanceof PDFDict) || seen.has(node)) continue;
    seen.add(node);
    const pairs = node.lookup(PDFName.of('Names'));
    for (let index = 0; pairs instanceof PDFArray && index + 1 < pairs.size(); index += 2) {
      const value = pairs.lookup(index + 1);
      if (value) yield [textIn(pairs.lookup(index)), value];
    }
    const kids = node.lookup(PDFName.of('Kids'));
    // From the last to the first, because the one that is put in last is looked at next.
    for (let index = kids instanceof PDFArray ? kids.size() - 1 : -1; index >= 0; index--) open.push((kids as PDFArray).lookup(index));
  }
}
