import { PDFDocument } from '@cantoo/pdf-lib';
import { expect, test } from 'vitest';
import { unpackPdf } from '../../../packages/e2e/src/readPdf.ts';
import { jpeg } from '../../../packages/e2e/src/samples/pictures.ts';
import { stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { FIRST, marked, PAGE, seenIn, tagged } from '../../../packages/pdf/test/tagged.ts';
import { redact } from '../src/engine/redact.ts';

const picture = { width: 595, height: 842, parts: [{ x: 0, y: 0, width: 595, height: 842, bytes: jpeg('page.jpg', 20, 10).bytes }] };

test('what a file says for screen readers stays behind, and nothing is left that leads there', async () => {
  // The heading goes on to the page that gets a box, and says what is under it. A note and a drawing of the other page are in there, too.
  const file = tagged([['H1', '/ActualText (Rent of 950)', [0, 'Rent of'], [1, '950']], ['Annot', '/Alt (Rent)', '<< /Type /OBJR /Obj 60 0 R >>'], ['P', '', `<< /Type /MCR /Pg ${PAGE} 0 R /Stm 50 0 R /MCID 0 >>`]], {
    page: ['/Annots [60 0 R]'], numbers: `50 [${FIRST + 2} 0 R] 60 ${FIRST + 1} 0 R`, objects: {
      50: stream(marked(0, 'Inside'), '/Type /XObject /Subtype /Form /BBox [0 0 595 842] /StructParents 50 /Resources << /Font << /F1 4 0 R >> >>'),
      60: '<< /Type /Annot /Subtype /Text /Contents (Dear) /Rect [0 0 9 9] /StructParent 60 >>', 2000: stream(`${marked(0, 'Rent of')} /X Do`),
    },
  });
  expect((await seenIn(file)).pages[0]).toContain('Rent of 950');
  const made = await redact(await PDFDocument.load(file), new Map([[1, picture]]));
  const { pages, words } = await seenIn(made);
  expect(pages).toEqual(['', '']);
  // The words themselves are there, with their numbers.
  expect([...words.values()].join(' ')).toContain('Rent of');
  expect(unpackPdf({ bytes: made })).not.toMatch(/950|Struct|MarkInfo/);
});
