import type { TestFile } from '../files.ts';
import { rawPages, rawPdf } from './rawPdf.ts';

/** A form of two pages. The sum on the first one adds up a number beside it and one on the second page, and nobody can write into it. */
export function sumForm(name: string, text = 'Page'): TestFile {
  const pages = rawPages([`${text} 1`, `${text} 2`]);
  const withFields = (page: number, fields: string) => (pages[page] as string).replace(/>>$/, `/Annots [${fields}] >>`);
  const field = (title: string, top: number, more: string) =>
    `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T (${title}) /Rect [60 ${top} 200 ${top + 20}] /DA (/F1 12 Tf 0 g) ${more} >>`;
  return rawPdf(name, {
    ...pages,
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R 21 0 R 22 0 R] /CO [21 0 R] /DR 3 0 R >> >>',
    4: withFields(4, '20 0 R 21 0 R'), 6: withFields(6, '22 0 R'),
    20: field('food', 680, '/V (100)'),
    21: field('sum', 640, '/V (700) /Ff 1 /AA << /C << /S /JavaScript /JS (AFSimple_Calculate\\("SUM", new Array \\("food", "heating"\\)\\);) >> >>'),
    22: field('heating', 680, '/V (600)'),
  });
}
