import { PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, test } from 'vitest';
import { stream, type Stream } from '../../e2e/src/samples/rawPdf.ts';
import { xfaForm } from '../../e2e/src/samples/xfaForm.ts';
import { any, promise, several, type Next } from '../../kit/test/promise.ts';
import { PageCopier } from '../src/copy/pages.ts';
import { load } from '../src/write.ts';
import { filledIn, valuesAmong } from '../src/xfa.ts';
import { shownIn } from './shownIn.ts';

/** Puts both pages into a new file, as pdf-pages and pdf-redact do it. The XFA part does not come along. */
async function copied(bytes: Uint8Array): Promise<Uint8Array> {
  const result = await PDFDocument.create();
  const copier = new PageCopier(result);
  for (const page of copier.copy(await load(bytes, null), [0, 1])) result.addPage(page);
  await copier.finish();
  const made = await result.save({ useObjectStreams: false });
  expect(Buffer.from(made).toString('latin1')).not.toContain('XFA');
  return made;
}

const BOX = { 12: stream('0 0 20 20 re f', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]'), 13: stream('', '/Type /XObject /Subtype /Form /BBox [0 0 20 20]') };
const TICK = '/FT /Btn /AP << /N << /1 12 0 R /Off 13 0 R >> >>';
const LIST = '/FT /Ch /Ff 2097152 /Opt [(Apple) (Pear) (Plum)]';

/** What is filled in as XFA, and what the fields hold then. */
const forms: [what: string, fields: [name: string, says?: string][], data: string, held: unknown[]][] = [
  ['a field that is empty, and another one of its name in another group that is not',
    [['form[0].Employer[0].Name[0]', '/V (Smith)'], ['form[0].Rehire[0].Name[0]']], '<form><Employer><Name>Smith</Name></Employer><Rehire><Name/></Rehire></form>', ['Smith', '']],
  ['the same, and the second one is filled in only there',
    [['form[0].Employer[0].Name[0]', '/V (Smith)'], ['form[0].Rehire[0].Name[0]']], '<form><Employer><Name>Smith</Name></Employer><Rehire><Name>Jones</Name></Rehire></form>', ['Smith', 'Jones']],
  ['groups of one name', [['form[0].Child[0].Name[0]'], ['form[0].Child[1].Name[0]']], '<form><Child><Name>Ana</Name></Child><Child><Name>Petar</Name></Child></form>', ['Ana', 'Petar']],
  ['groups without a name', [['form[0].#subform[0].Name[0]'], ['form[0].#subform[1].Name[1]']], '<form><Name>Ana</Name><Name>Petar</Name></form>', ['Ana', 'Petar']],
  ['a group that the values know nothing of', [['form[0].Page1[0].Town[0]']], '<form><Town>Sofia</Town></form>', ['Sofia']],
  ['two such groups, so that nobody can tell which is which', [['form[0].Page1[0].Town[0]'], ['form[0].Page2[0].Town[0]']], '<form><Town>Sofia</Town><Town>Varna</Town></form>', ['', '']],
  ['the same text in two places', [['form[0].#subform[0].Case[0]'], ['form[0].#subform[1].Case[1]']], '<form><Case>17</Case></form>', ['17', '17']],
  ['nothing, where the field has something to begin with', [['form[0].Country[0]', '/DV (Bulgaria)']], '<form><Country/></form>', ['']],
  ['a field that the values know nothing of', [['form[0].Country[0]', '/DV (Bulgaria)'], ['form[0].Town[0]']], '<form><Name>Ana</Name></form>', ['Bulgaria', '']],
  ['a group of values that is called like the field', [['form[0].Date[0]']], '<form><Date><Day>1</Day><Month>2</Month></Date></form>', ['']],
  ['signs of other languages, and those that XML has other uses for', [['form[0].Name[0]']], '<form><Name>Мария &amp; Ко. &lt;&#x31;&#50;&gt; &quot;&apos;</Name></form>', ['Мария & Ко. <12> "\'']],
  ['several lines', [['form[0].Address[0]', '/Ff 4096']], '<form><Address>Shipka 12&#xD;\nSofia</Address></form>', ['Shipka 12\r\nSofia']],
  ['letters with a look of their own', [['form[0].Note[0]', '/Ff 33558528']],
    '<form><Note><body xmlns="http://www.w3.org/1999/xhtml"><p>Not <b>here</b></p><p>but there</p></body></Note></form>', ['Not here\nbut there']],
  ['comments, and words to a program', [['form[0].Name[0]']], '<!-- <form><Name>No</Name></form> --><form a="1 > 0" b=\'"\'><?ask not?><Name >A<!-- n -->n<![CDATA[<a>]]></Name\n></form>', ['An<a>']],
  ['several things chosen from a list', [['form[0].Fruit[0]', LIST]], '<form><Fruit><value>Apple</value><value>Plum</value></Fruit></form>', [['Apple', 'Plum']]],
  ['one thing chosen from a list', [['form[0].Fruit[0]', LIST]], '<form><Fruit>Pear</Fruit></form>', [['Pear']]],
  ['another one than before', [['form[0].Fruit[0]', `${LIST} /I [0 2]`]], '<form><Fruit>Pear</Fruit></form>', [['Pear']]],
  ['a ticked box', [['form[0].Agreed[0]', TICK], ['form[0].Insured[0]', TICK]], '<form><Agreed>1</Agreed><Insured>0</Insured></form>', ['1', 'Off']],
];

const heldIn = async (bytes: Uint8Array) => (await shownIn(bytes)).map(([, value]) => value);
/** A page with only these on it, in the place of the first one. */
const pageWith = (...places: number[]) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Annots [${places.map((place) => `${place} 0 R`).join(' ')}] >>`;
/** A place of the first field, for one that has several. */
const place = (y: number, says = '/DA (/Helv 12 Tf 0 g)') => `<< /Type /Annot /Subtype /Widget /Parent 20 0 R /F 4 /Rect [200 ${y} 220 ${y + 20}] ${says} >>`;

describe('what a form holds as XFA', () => {
  test.each(forms)('%s', async (_, fields, data, expected) => {
    const file = xfaForm(fields, data, { objects: BOX });
    expect(await heldIn(file)).toEqual(expected);
    // The new file says the same without that part.
    expect(await heldIn(await copied(file))).toEqual(expected);
  });

  test('is drawn in the place of how the field was drawn when it was empty', async () => {
    const empty = '/AP << /N 13 0 R >>';
    const file = xfaForm([['form[0].Name[0]', empty], ['form[0].Town[0]', empty], ['form[0].Agreed[0]', `${TICK} /AS /Off`], ['form[0].Insured[0]', `${TICK} /AS /Off`]],
      '<form><Name>Ana</Name><Town/><Agreed>1</Agreed><Insured>0</Insured></form>', { objects: BOX });
    const expected = [['Ana', 'Ana'], ['', ''], ['■', '1'], ['', 'Off']];
    expect(await shownIn(file)).toEqual(expected);
    expect(await shownIn(await copied(file))).toEqual(expected);
  });

  test('chooses one of several buttons', async () => {
    const button = (y: number, state: number) => place(y, `/AS /Off /AP << /N << /${state} 12 0 R /Off 13 0 R >> >>`);
    const file = xfaForm([['form[0].Kind[0]', '/FT /Btn /Ff 49152 /Kids [30 0 R 31 0 R]']], '<form><Kind>2</Kind></form>', {
      objects: { ...BOX, 4: pageWith(30, 31), 30: button(700, 1), 31: button(600, 2) },
    });
    for (const one of [file, await copied(file)]) expect((await shownIn(one)).map(([drawn]) => drawn)).toEqual(['', '■']);
  });

  test('is written once for a field that stands in two places', async () => {
    const file = xfaForm([['form[0].Name[0]', '/Kids [30 0 R 31 0 R]']], '<form><Name>Ana</Name></form>', { objects: { 4: pageWith(30, 31), 30: place(700), 31: place(600) } });
    const made = await copied(file);
    for (const one of [file, made]) expect(await shownIn(one)).toEqual([['Ana', 'Ana'], ['Ana', 'Ana']]);
    expect(Buffer.from(made).toString('latin1').match(/\/V </g)).toHaveLength(1);
  });

  test('comes along where nobody sees it too, as all other fields do', async () => {
    const file = xfaForm([['form[0].Number[0]', '/F 2'], ['form[0].Secret[0]', '/Ff 8192']], '<form><Number>AB-17</Number><Secret>tiger</Secret></form>');
    for (const one of [file, await copied(file)]) expect(await heldIn(one)).toEqual(['AB-17', 'tiger']);
  });

  test.each<[string, string, string]>([
    ['damaged', '<form><Name>Ana</form>', 'Ana'],
    ['cut off', '<form><Name>Ana', 'Ana'],
    ['in many layers', `${'<form>'.repeat(5000)}<Name>Ana</Name>${'</form>'.repeat(5000)}`, ''],
  ])('values that are %s are kept as far as they are shown', async (_, data, name) => {
    const file = xfaForm([['form[0].Name[0]'], ['form[0].Town[0]', '/V (Sofia)']], data);
    for (const one of [file, await copied(file)]) expect(await heldIn(one)).toEqual([name, 'Sofia']);
  });

  const ANA = '<xfa:datasets><xfa:data><form><Name>Ana</Name></form></xfa:data></xfa:datasets>';
  test.each<[string, string, Record<number, string | Stream>?]>([
    ['if there are only two pieces', 'Ana', { 8: '<< /Fields [200 0 R] /XFA [(template) 9 0 R (datasets) 10 0 R] >>', 9: stream('<template/>') }],
    ['if one is all there is', 'Ana', { 8: '<< /Fields [200 0 R] /XFA 10 0 R >>', 10: stream(`<xdp:xdp>${ANA}</xdp:xdp>`) }],
    ['or nothing, if the piece is not there', '', { 10: 'null' }],
    ['or nothing, if it is no piece', '', { 10: '(datasets)' }],
    ['or nothing, if it cannot be unpacked', '', { 10: stream(ANA, '/Filter /FlateDecode') }],
  ])('is shown and kept alike %s', async (_, name, objects) => {
    const file = xfaForm([['form[0].Name[0]']], '<form><Name>Ana</Name></form>', { objects });
    for (const one of [file, await copied(file)]) expect(await heldIn(one)).toEqual([name]);
  });

  const bytes = (text: string) => new TextEncoder().encode(text);
  test.each<[string, [called: string, bytes: Uint8Array][], string?]>([
    ['one of several pieces', [['preamble', bytes('<xdp:xdp>')], ['datasets', bytes(ANA)], ['postamble', bytes('</xdp:xdp>')]], 'Ana'],
    ['the only two pieces', [['template', bytes('<template/>')], ['datasets', bytes(ANA)]], 'Ana'],
    ['one piece with all of it', [['', bytes(`<?xml version="1.0"?><xdp:xdp><template><form/></template>${ANA}</xdp:xdp>`)]], 'Ana'],
    ['pieces that are called otherwise', [['a', bytes('<xdp:xdp>')], ['b', bytes(ANA)], ['c', bytes('</xdp:xdp>')]], 'Ana'],
    ['a piece with a mark of its letters at the beginning', [['datasets', bytes(`\ufeff${ANA}`)]], 'Ana'],
    ['a piece with other names for the same', [['datasets', bytes(ANA.replaceAll('xfa:', ''))]], 'Ana'],
    ['a piece in letters that nobody can read', [['datasets', new Uint8Array([...bytes(ANA.replace('Ana', '')), 0xff])]]],
    ['a piece with nothing in it', [['datasets', new Uint8Array()]]],
  ])('are found in %s', (_, pieces, expected) => {
    const values = valuesAmong(pieces);
    expect(values && filledIn(values, 'form[0].Name[0]')).toBe(expected);
  });
});

/** Something that is filled in, with the whole name of its field. */
type Held = [field: string, text: string];
const NAMES = ['Name', 'Town', 'a', 'Име', 'x-1', 'values'];
const TEXTS = ['a', 'Ж', ' ', '<', '>', '&', '"', "'", ']]>', '\n', '😀', '&amp;', '-->', '/'];
/** Text as it is written in XML, in one of the ways that there are for it. */
const spelledOut = (next: Next, text: string): string => Array.from(text.split(']]>').join(']]\0>'), (sign) => {
  if (sign === '\0') return '';
  const code = sign.codePointAt(0)!;
  const byNumber = [`&#${code};`, `&#x${code.toString(16)};`, `&#x${code.toString(16).toUpperCase()};`];
  const own = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[sign];
  return any(next, own ? [own, ...byNumber] : [sign, sign, sign, ...byNumber]);
}).join('');
const inBetween = (next: Next): string => any(next, ['', '', '', '\n  ', '<!-- <Name>No</Name> -->', '<?ask > ?>']);

promise('what is filled in as XFA is found, however it is written', {
  rounds: 400,
  make: (next): { xml: string; held: Held[] } => {
    const held: Held[] = [];
    const write = (names: string[], above: string, depth: number): string => names.map((name, index) => {
      const field = `${above}${name}[${names.slice(0, index).filter((other) => other === name).length}]`;
      const says = any(next, ['', '', ' ', ' a="1 > 0"', ` b='"/>'`, '\nxmlns:x="y"']);
      const end = any(next, ['', ' ']);
      if (depth < 4 && next(3) === 2) return `${inBetween(next)}<${name}${says}>${write(several(next, 3, () => any(next, NAMES), 1), `${field}.`, depth + 1)}${inBetween(next)}</${name}${end}>`;
      const text = several(next, 6, () => any(next, TEXTS)).join('');
      held.push([field, /\S/.test(text) ? text : '']);
      if (!text && next(2)) return `<${name}${says}/>`;
      const written = next(3) === 2 ? `<![CDATA[${text.replaceAll(']]>', ']]]]><![CDATA[>')}]]>` : spelledOut(next, text);
      return `<${name}${says}>${written}</${name}${end}>${inBetween(next)}`;
    }).join('');
    const xml = write(several(next, 4, () => any(next, NAMES), 1), '', 0);
    return { xml, held };
  },
  keep: ({ xml, held }) => {
    const values = valuesAmong([['datasets', new TextEncoder().encode(`<xfa:datasets><xfa:data>${xml}</xfa:data></xfa:datasets>`)]])!;
    for (const [field, text] of held) expect(filledIn(values, field)).toBe(text);
  },
});
