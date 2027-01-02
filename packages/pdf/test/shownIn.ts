import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { lyingOn, tellValues } from '../src/lying.ts';
import './ownWorker.ts';

/** What there is to see in each field of a form, from the first page to the last: a text, or a box of its own. And what pdf.js says of it. */
export async function shownIn(bytes: Uint8Array): Promise<[drawn: string, value: unknown][]> {
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const fields: [string, unknown][] = [];
  for (let number = 1; number <= doc.numPages; number++) {
    const page = await doc.getPage(number);
    const notes = await lyingOn(page);
    const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: tellValues(page, notes) });
    const drawn = new Map<string, string>();
    let field = '';
    for (const [index, command] of fnArray.entries()) {
      const given = argsArray[index] as [unknown];
      // A way that only cuts off what is outside of it paints nothing.
      const isPainted = command === OPS.constructPath && given[0] !== OPS.endPath;
      if (command === OPS.beginAnnotation) field = given[0] as string;
      if (command === OPS.endAnnotation) field = '';
      const text = command === OPS.showText ? (given[0] as { unicode?: string }[]).map(({ unicode = '' }) => unicode).join('') : isPainted ? '■' : '';
      if (field && text) drawn.set(field, [drawn.get(field), text].filter(Boolean).join(' / '));
    }
    fields.push(...notes.map(({ id, fieldValue }): [string, unknown] => [drawn.get(id) ?? '', fieldValue]));
  }
  await doc.loadingTask.destroy();
  return fields;
}
