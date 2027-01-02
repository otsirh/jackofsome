import { rawPdf, stream, type Stream } from './rawPdf.ts';

/**
 * A form that is written down twice, as Adobe's programs make them: in its fields, and once more as XFA. `fields` stand on the
 * first page one under the other. Each has its whole name, such as `form[0].#subform[0].Name[0]`, and what else its dictionary
 * says. `data` is what is filled in as XFA. There is a second page without any field.
 */
export function xfaForm(fields: [name: string, says?: string][], data: string, { objects = {} }: { objects?: Record<number, string | Stream> } = {}): Uint8Array {
  const FIRST_FIELD = 20;
  const FIRST_GROUP = 200;
  const groups = new Map<string, { name: string; above: string; kids: string[] }>();
  const numberOf = (whole: string) => FIRST_GROUP + [...groups.keys()].indexOf(whole);
  const places = fields.map(([whole], index) => {
    const names = whole.split('.');
    let kid = `${FIRST_FIELD + index} 0 R`;
    for (let length = names.length - 1; length > 0; length--) {
      const group = names.slice(0, length).join('.');
      const isKnown = groups.has(group);
      if (!isKnown) groups.set(group, { name: names[length - 1]!, above: names.slice(0, length - 1).join('.'), kids: [] });
      groups.get(group)!.kids.push(kid);
      if (isKnown) break;
      kid = `${numberOf(group)} 0 R`;
    }
    return { name: names.at(-1)!, above: names.slice(0, -1).join('.') };
  });
  const tops = [...groups].filter(([, { above }]) => !above).map(([whole]) => `${numberOf(whole)} 0 R`);
  const parent = (above: string) => (above ? `/Parent ${numberOf(above)} 0 R` : '');
  const top = (index: number) => 760 - 30 * index;
  return rawPdf('form.pdf', {
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm 8 0 R >>',
    2: '<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>',
    3: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    4: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R /Annots [${fields.map((_, index) => `${FIRST_FIELD + index} 0 R`).join(' ')}] >>`,
    5: stream(`BT /F1 12 Tf ${fields.map(([whole], index) => `1 0 0 1 40 ${top(index) - 16} Tm (${whole.split('.').at(-1)!.replace(/\[\d+\]$/, '')}) Tj`).join(' ')} ET`),
    6: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents 7 0 R >>',
    7: stream('BT /F1 20 Tf 40 760 Td (Second page) Tj ET'),
    8: `<< /Fields [${tops.join(' ')}] /DR << /Font << /Helv 3 0 R >> >> /DA (/Helv 0 Tf 0 g) /XFA [(preamble) 9 0 R (datasets) 10 0 R (postamble) 11 0 R] >>`,
    9: stream('<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/">'),
    10: stream(new TextEncoder().encode(`<xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/"><xfa:data>${data}</xfa:data></xfa:datasets>`)),
    11: stream('</xdp:xdp>'),
    ...objects,
    ...Object.fromEntries(places.map(({ name, above }, index) => {
      const says = fields[index]![1] ?? '';
      return [FIRST_FIELD + index, `<< /Type /Annot /Subtype /Widget ${says.includes('/FT') ? '' : '/FT /Tx'} /T (${name}) ${parent(above)} /F 4 /P 4 0 R /Rect [200 ${top(index) - 22} 420 ${top(index)}] /DA (/Helv 12 Tf 0 g) ${says} >>`];
    })),
    ...Object.fromEntries(Array.from(groups.values(), ({ name, above, kids }, index) => [FIRST_GROUP + index, `<< /T (${name}) ${parent(above)} /Kids [${kids.join(' ')}] >>`])),
  }).bytes;
}
