import { PDFDict, PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { expect, test } from 'vitest';
import { stream } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { find, FIRST, marked, PAGE, tagged, type Part } from '../../../packages/pdf/test/tagged.ts';
import { codec, fakeJpeg, run } from './helpers.ts';

test('screen readers find what they found, also where two elements or two drawings are alike', async () => {
  /** Two pages made by one program: each has the same words, the same letterhead and the same photo, and elements that say the same. */
  const page = (index: number): Part => ['Sect', '',
    ['P', '', [index, 'Dear reader']], ['P', '', `<< /Type /MCR /Pg ${PAGE + index} 0 R /Stm ${50 + index} 0 R /MCID 5 >>`], ['P', ''], ['Figure', '/Alt (Our office)', [index, 'photo']], ['Table', '', ['TR', '', ['TD', ''], ['TD', '']]],
  ];
  const head = stream(marked(5, 'Letterhead'), '/Type /XObject /Subtype /Form /BBox [0 0 595 842] /StructParents 50 /Resources << /Font << /F1 4 0 R >> >>');
  const photo = stream(fakeJpeg(1600, 1200, 3, 60_000), '/Type /XObject /Subtype /Image /Width 1600 /Height 1200 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode');
  const none = 'null '.repeat(5);
  const content = `q 400 0 0 300 40 40 cm /Photo Do Q /Head Do ${marked(0, 'Dear reader')} ${marked(1, 'photo', 600)}`;
  const own = (index: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${2000 + index} 0 R /StructParents ${index}
    /Resources << /Font << /F1 4 0 R >> /XObject << /Head ${50 + index} 0 R /Photo ${60 + index} 0 R >> >> >>`;
  const file = tagged([page(0), page(1)], {
    root: '/ParentTreeNextKey 52', numbers: `50 [${none} ${FIRST + 2} 0 R] 51 [${none} ${FIRST + 11} 0 R]`,
    objects: { 50: head, 51: { ...head, dictionary: head.dictionary.replace('/StructParents 50', '/StructParents 51') }, 60: photo, 61: photo, [PAGE]: own(0), [PAGE + 1]: own(1), 2000: stream(content), 2001: stream(content) },
  });
  const made = await run(file, 40_000, codec().recode);
  // The photo is there once now, and smaller. So something was done to the file.
  expect([made.recoded, made.size < file.length / 2]).toEqual([1, true]);
  const before = await find(file);
  const sect = 'Sect[P[Dear reader] P[Letterhead] P Figure{Alt: Our office}[photo] Table[TR[TD TD]]]';
  expect(before.whole).toBe(`${sect} ${sect}`);
  expect(await find(made.file)).toEqual(before);
  // Two cells of a row say the same in every word, and are two.
  const elements = (await PDFDocument.load(made.file)).context.enumerateIndirectObjects().filter(([, object]) => object instanceof PDFDict && object.lookup(PDFName.of('Type')) === PDFName.of('StructElem'));
  expect(elements.length).toBe(18);
});
