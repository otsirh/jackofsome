import { PDFDict, PDFDocument, PDFName, PDFRef, PDFString } from '@cantoo/pdf-lib';
import { describe, expect, test } from 'vitest';
import { openPdf, type OpenedPdf } from '../src/engine/open.ts';
import { isOn } from '../src/engine/read.ts';
import type { ButtonWidget, FieldValues, TextWidget } from '../src/engine/types.ts';
import { fill, formFile, looksOf, reopen } from './filled-forms.ts';

/*
 * What a person fills in is shown by pdf.js and written by pdf-lib. Wherever the two read a form otherwise, the saved file says
 * something else than what was on the screen. `random-fields.test.ts` has found these.
 */

const place = (up: number, says: string, width = 120, height = 20) =>
  `<< /Type /Annot /Subtype /Widget /F 4 /Rect [10 ${up} ${10 + width} ${up + height}] ${says} >>`;
const text = (says: string, width?: number, height?: number) => place(10, `/FT /Tx /T (a) ${says}`, width, height);
const list = (says: string, height = 60) => place(10, `/FT /Ch /T (a) ${says}`, 120, height);
const [MENU, TAKES_OTHERS, SEVERAL] = [1 << 17, 1 << 18, 1 << 21];
const unicode = (words: string) => `<FEFF${Array.from(words, (letter) => letter.charCodeAt(0).toString(16).padStart(4, '0')).join('')}>`;

/** Fills in the field of a form, and tells what each place shows in the file, and what it is given for. */
async function saved(file: File, changes: FieldValues | ((pdf: OpenedPdf) => FieldValues)) {
  const pdf = await openPdf(file);
  const bytes = await fill(pdf, typeof changes === 'function' ? changes(pdf) : changes);
  const again = await reopen(bytes);
  const looks = await looksOf(await again.doc.getPage(1), again.widgets);
  return { pdf, bytes, again, looks: again.widgets.map(({ id }) => looks.get(id)!), doc: await PDFDocument.load(bytes, { updateMetadata: false }) };
}
const objectOf = (doc: PDFDocument, { id }: { id: string }) => doc.context.lookup(PDFRef.of(Number.parseInt(id, 10)), PDFDict);
const shownOn = ({ widgets, values }: OpenedPdf) => widgets.map((widget) => isOn(widget as ButtonWidget, widgets.find(({ id }) => id === values[widget.field]) as ButtonWidget | undefined));

describe('a text', () => {
  test('has the color and the size that the form asks for, and not those that it takes back before', async () => {
    const { looks: [look] } = await saved(formFile({ 20: text('/DA (q /Helv 20 Tf 1 0 0 rg Q /Helv 8 Tf)') }), { a: 'Ab' });
    expect([[...look!.colors], look!.lines.map(({ size }) => size)]).toEqual([['#000000'], [8]]);
  });

  test('is turned as on the screen if the field says it the way a note does', async () => {
    const { pdf, looks: [look] } = await saved(formFile({ 20: text('/Rotate 90 /DA (/Helv 5 Tf 0 g)', 60, 60) }), { a: 'Ab' });
    expect(pdf.widgets[0]!.turn).toBe(270);
    expect(look!.lines.map(({ left, size }) => [left, size].map(Math.round))).toEqual([[3, 5]]);
  });

  test('that is written into a saved file has the size that the form asks for, and not the one that a longer text needed', async () => {
    const long = 'The tenant pays the rent by bank transfer on the first working day of every month.';
    const { again, looks: [first] } = await saved(formFile({ 20: text('/DA (/Helv 0 Tf 0 g)') }), { a: long });
    expect(first!.lines[0]!.size).toBeLessThan(6);
    expect((again.widgets[0] as TextWidget).fontSize).toBe(0);
    const later = await reopen(await fill(again, { a: 'Ab' }));
    expect((await looksOf(await later.doc.getPage(1), later.widgets)).get(later.widgets[0]!.id)!.lines[0]!.size).toBe(12);
  });

  test('has the size that another program has given it since', async () => {
    const { bytes, pdf } = await saved(formFile({ 20: text('/DA (/Helv 0 Tf 0 g)') }), { a: 'The tenant pays the rent by bank transfer on the first working day.' });
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    objectOf(doc, pdf.widgets[0]!).set(PDFName.of('DA'), PDFString.of('/Helv 9 Tf 0 g'));
    const changed = await openPdf(new File([new Uint8Array(await doc.save({ updateFieldAppearances: false }))], 'changed.pdf'));
    expect((changed.widgets[0] as TextWidget).fontSize).toBe(9);
  });

  test('leaves nothing of an old one that had styles', async () => {
    const { doc, pdf } = await saved(formFile({ 20: text(`/Ff ${1 << 25} /V (Secret) /RV (<body><p>Secret</p></body>)`) }), { a: 'Ab' });
    expect(objectOf(doc, pdf.widgets[0]!).toString()).not.toMatch(/RV|Secret/);
  });

  test('keeps its lines where only the place that it was written in has several', async () => {
    const field = { 20: '<< /FT /Tx /T (a) /Kids [21 0 R 22 0 R] >>', 21: place(10, '/Parent 20 0 R /Ff 4096', 120, 60), 22: place(100, '/Parent 20 0 R') };
    const { again, looks } = await saved(formFile(field), { a: 'two\nlines' });
    expect([again.values.a, ...looks.map(({ lines }) => lines.map((line) => line.text))]).toEqual(['two\nlines', ['two', 'lines'], ['two lines']]);
  });

  test('is no password if none of its places says so, but only the field above them', async () => {
    const field = { 20: '<< /FT /Tx /T (a) /Ff 8192 /V (Old) /Kids [21 0 R] >>', 21: place(10, '/Parent 20 0 R /Ff 4096', 120, 60), 22: place(100, '/FT /Tx /T (b)') };
    const { pdf, looks } = await saved(formFile(field, { form: '/NeedAppearances true' }), { b: 'Ab' });
    expect([pdf.values, ...looks.map(({ lines }) => lines.map((line) => line.text))]).toEqual([{ a: 'Old', b: '' }, ['Old'], ['Ab']]);
  });

  test('stays a password where one of its name was enough to say so, and now has to have a name of its own', async () => {
    const fields = { 20: place(10, '/FT /Tx /T (a) /Ff 8192'), 21: place(40, '/FT /Tx /T (a) /V (Secret)'), 22: place(70, '/FT /Ch /T (a) /Opt [(Ab)]') };
    const { pdf, again, looks } = await saved(formFile(fields), ({ widgets }) => ({ [widgets[2]!.field]: ['Ab'] }));
    const passwords = ['password', 'password', 'choice'];
    expect([pdf, again].map(({ widgets }) => widgets.map(({ kind }) => kind))).toEqual([passwords, passwords]);
    expect([new Set(again.widgets.map(({ field }) => field)).size, JSON.stringify([again.values, looks.slice(0, 2)])]).toEqual([3, expect.not.stringContaining('Secret')]);
  });

  describe('is no password where only a place that is on no page is marked as one', () => {
    const wordsOf = ({ lines }: { lines: { text: string }[] }) => lines.map((line) => line.text);
    const places = (says = '') => ({ 20: `<< /FT /Tx /T (a) ${says} /Kids [21 0 R 22 0 R] >>`, 21: place(10, '/Parent 20 0 R'), 22: place(100, '/Parent 20 0 R /Ff 8192') });

    test.each<[what: string, fields: Record<number, string>, onPage: number[]]>([
      ['of the same field', places(), [21]],
      ['of another field with its name', { 20: place(10, '/FT /Tx /T (a)'), 21: place(40, '/FT /Tx /T (a) /Ff 8192') }, [20]],
    ])('%s', async (_, fields, onPage) => {
      const { again, looks } = await saved(formFile(fields, { onPage }), { a: 'Ab' });
      expect([again.widgets.map(({ kind }) => kind), again.values, looks.map(wordsOf)]).toEqual([['text'], { a: 'Ab' }, [['Ab']]]);
    });

    test('also if nobody has changed it', async () => {
      const { pdf, looks } = await saved(formFile({ ...places('/V (Old)'), 23: place(190, '/FT /Tx /T (b)') }, { onPage: [21, 23], form: '/NeedAppearances true' }), { b: 'Ab' });
      expect([pdf.values, looks.map(wordsOf)]).toEqual([{ a: 'Old', b: '' }, [['Old'], ['Ab']]]);
    });

    test('but it is one if the page has a place that is marked, although that is hidden', async () => {
      const fields = { ...places('/V (Secret)'), 22: place(100, '/Parent 20 0 R /Ff 8192').replace('/F 4', '/F 2'), 23: place(190, '/FT /Tx /T (b)') };
      const { pdf, looks } = await saved(formFile(fields, { form: '/NeedAppearances true' }), { b: 'Ab' });
      expect(JSON.stringify([pdf.values, looks])).not.toContain('Secret');
    });

    test('and one that is nowhere on the screen stays what it says', async () => {
      const hidden = place(10, '/FT /Tx /T (a) /V (Secret) /Ff 8192').replace('/F 4', '/F 2');
      const { pdf, looks } = await saved(formFile({ 20: hidden, 21: place(100, '/FT /Tx /T (b)') }, { form: '/NeedAppearances true' }), { b: 'Ab' });
      expect(JSON.stringify([pdf.values, looks])).not.toContain('Secret');
    });
  });

  test.each(['\n\nAb', '   \nAb'])('is in the file although a low field has room only for its empty first line: %j', async (words) => {
    const { again, looks: [look] } = await saved(formFile({ 20: text('/Ff 4096', 16, 8) }), { a: words });
    expect([again.values.a, look!.lines.map((line) => line.text.trim()).join('')]).toEqual([words, '']);
  });

  test('that is so long that the file has it as a stream is on the screen too, unless it is a password', async () => {
    expect((await openPdf(formFile({ 20: text('/V 13 0 R') }))).values).toEqual({ a: 'A long text' });
    expect((await openPdf(formFile({ 20: text('/Ff 8192 /V 13 0 R') }))).values).toEqual({ a: '' });
    // One that cannot be unpacked is no reason not to open the file.
    expect((await openPdf(formFile({ 20: text('/V 15 0 R') }))).values).toEqual({ a: '' });
  });

  test.each([
    ['a language', unicode('\x1bde\x1bMünchen')], ['half a letter', '<FEFF0041D83D>'], ['half a pair', '<FEFF004100>'], ['a wrong byte', '<EFBBBF41FF>'],
    ['the other order', '<FFFE41004200>'], ['letters of a byte', '(\\200 \\240 \\344)'], ['a name', '/J#fcrgen'],
  ])('with %s in it is drawn as it was on the screen where the file leaves that to readers', async (_, value) => {
    const other = place(100, '/FT /Tx /T (b)');
    const { pdf, looks } = await saved(formFile({ 20: text(`/V ${value}`), 21: other }, { form: '/NeedAppearances true' }), { b: 'Ab' });
    expect(pdf.values.a).not.toBe('');
    expect(looks[0]!.lines.map((line) => line.text).join('').normalize()).toBe((pdf.values.a as string).replace('\0', '').normalize());
  });
});

describe('a list', () => {
  const rows = (look: { lines: { text: string }[] }) => look.lines.map((line) => line.text);

  test.each<[string, string, string[]]>([
    ['as names', '[/A /B]', ['A', 'B']],
    ['with a language', `[[(1) ${unicode('\x1ben\x1bGermany')}] [(2) (France)]]`, ['Germany', 'France']],
    ['with a line break', '[(Two\\nlines) (Next)]', ['Two lines', 'Next']],
  ])('shows its options as on the screen: %s', async (_, options, shown) => {
    const { pdf, looks: [look] } = await saved(formFile({ 20: list(`/Opt ${options}`) }), ({ widgets }) => ({ a: [(widgets[0] as { options: { value: string }[] }).options[1]!.value] }));
    expect(pdf.widgets.map(({ kind }) => kind)).toEqual(['choice']);
    expect([rows(look!), look!.chosen]).toEqual([shown, 1]);
  });

  test.each([['that have the same name', '[[(a) (Same)] [(b) (Same)] [(c) (Other)]]', 'b'], ['that stand for the same', '[[(b) (One)] [(b) (Two)] [(c) (Three)]]', 'b']])(
    'marks only one of two options %s', async (_, options, value) => {
      const { looks: [look], again } = await saved(formFile({ 20: list(`/Opt ${options}`) }), { a: [value] });
      expect([look!.chosen, look!.lines.length, again.values]).toEqual([1, 3, { a: [value] }]);
    });

  test('shows what it holds besides its options as well, if that is still chosen', async () => {
    const { looks: [look], again } = await saved(formFile({ 20: list(`/Ff ${SEVERAL} /V (Burgas) /Opt [(Varna) (Ruse)]`) }), { a: ['Burgas', 'Ruse'] });
    expect([rows(look!), look!.chosen, again.values]).toEqual([['Burgas', 'Varna', 'Ruse'], 2, { a: ['Burgas', 'Ruse'] }]);
  });

  test('has the option that the file says, although another one is called like that', async () => {
    const { values } = await openPdf(formFile({ 20: list(`/Ff ${MENU} /V (1) /Opt [[(0) (1)] [(1) (2)] [(2) (3)]]`) }));
    expect(values).toEqual({ a: ['1'] });
  });

  test('has an empty text for an option that is nothing', async () => {
    const { values } = await openPdf(formFile({ 20: list(`/Ff ${SEVERAL} /I [0 1] /Opt [(Varna) []]`) }));
    expect(values).toEqual({ a: ['Varna', ''] });
  });

  test('is of the kind that its seen place says, also if one is of another kind that nobody can see', async () => {
    const field = {
      20: `<< /FT /Ch /T (a) /Ff ${MENU | TAKES_OTHERS} /Opt [(Varna) (Ruse)] /Kids [21 0 R 22 0 R] >>`,
      21: place(10, '/Parent 20 0 R').replace('/F 4', '/F 2'), 22: place(100, '/Parent 20 0 R /Ff 0', 120, 60),
    };
    const { again, looks: [look] } = await saved(formFile(field), { a: ['Ruse'] });
    expect([again.widgets.map(({ kind }) => kind), again.values]).toEqual([['choice'], { a: ['Ruse'] }]);
    expect([rows(look!), look!.chosen]).toEqual([['Varna', 'Ruse'], 1]);
    const turnedRound = { ...field, 21: field[21].replace('/F 2', '/F 4'), 22: field[22].replace('/F 4', '/F 2') };
    expect((await saved(formFile(turnedRound), { a: '' })).again.values).toEqual({ a: '' });
  });

  test('is of one kind in all of its places', async () => {
    const field = { 20: `<< /FT /Ch /T (a) /Ff ${MENU | TAKES_OTHERS} /Opt [(Varna) (Ruse)] /V (Ruse) /Kids [21 0 R 22 0 R] >>`, 21: place(10, '/Parent 20 0 R'), 22: place(100, '/Parent 20 0 R /Ff 0') };
    const { pdf, looks } = await saved(formFile(field), { a: 'Varna' });
    expect([pdf.widgets.map(({ kind }) => kind), pdf.values]).toEqual([['text', 'text'], { a: 'Ruse' }]);
    expect(looks.map(rows)).toEqual([['Varna'], ['Varna']]);
    expect((await saved(formFile(field), { a: '' })).looks.map(rows)).toEqual([[], []]);
    // And where nobody has written anything into it, but the file leaves it to readers to draw all fields.
    const beside = { ...field, 22: place(100, '/Parent 20 0 R /Ff 0', 120, 60), 23: place(190, '/FT /Tx /T (b)') };
    expect((await saved(formFile(beside, { form: '/NeedAppearances true' }), { b: 'Ab' })).looks.map(rows)).toEqual([['Ruse'], ['Ruse'], ['Ab']]);
  });
});

describe('a button', () => {
  const [ROUND, TOGETHER] = [1 << 15, 1 << 25];
  const DRAWN = '/AP << /N << /Yes 10 0 R /Off 11 0 R >> >>';
  /** Three round buttons of one field, and what each of them says. */
  const three = (field: string, ...says: string[]) => formFile({
    20: `<< /FT /Btn /T (a) ${field} /Kids [21 0 R 22 0 R 23 0 R] >>`, ...Object.fromEntries(says.map((own, index) => [21 + index, place(10 + 40 * index, `/Parent 20 0 R ${own}`, 20)])),
  });
  const statesIn = (doc: PDFDocument) => [21, 22, 23].map((id) => String(objectOf(doc, { id: `${id}R` }).get(PDFName.of('AS'))));

  test('goes on alone if the others have another name on the screen, although they have the same one in the file', async () => {
    const file = three(`/Ff ${ROUND | TOGETHER} /Opt [(first) (second) (third)]`, DRAWN, DRAWN, DRAWN);
    const { doc, again } = await saved(file, ({ widgets }) => ({ a: widgets[1]!.id }));
    expect([statesIn(doc), shownOn(again)]).toEqual([['/Off', '/Yes', '/Off'], [false, true, false]]);
  });

  test.each([
    ['all of them have the same name in the file', `/Ff ${ROUND} /V /Yes /Opt [(first) (second) (third)]`, '/AS /Yes'],
    ['the field leaves out its value', `/Ff ${ROUND}`, '/AS /Yes'],
  ])('is on that the file shows, if %s', async (_, field, state) => {
    expect(shownOn(await openPdf(three(field, `${DRAWN} /AS /Off`, `${DRAWN} ${state}`, `${DRAWN} /AS /Off`)))).toEqual([false, true, false]);
  });

  test.each(['/Off 11 0 R', '/1 99 0 R /Off 11 0 R'])('that is on without a drawing is on, if the file leaves its drawings to readers: %s', async (drawings) => {
    const file = three(`/Ff ${ROUND}`, DRAWN, `/AP << /N << ${drawings} >> >> /AS /1`, DRAWN);
    const undrawn = new File([new Uint8Array(Buffer.from((await file.text()).replace('/DR <<', '/NeedAppearances true /DR <<'), 'latin1'))], 'form.pdf');
    expect(shownOn(await openPdf(undrawn))).toEqual([false, true, false]);
  });

  test('keeps the name of its state if it has no drawing for it and is switched off', async () => {
    const box = place(10, '/FT /Btn /T (a) /V /Ja /AS /Ja /AP << /N << /Off 11 0 R >> >>', 20);
    const { pdf, again } = await saved(formFile({ 20: box }), { a: '' });
    expect([pdf, again].map(({ widgets }) => (widgets[0] as ButtonWidget).onValue)).toEqual(['Ja', 'Ja']);
    expect(shownOn(again)).toEqual([false]);
  });

  test('takes one along from another field of the same name, although that one would not take it along', async () => {
    const two = [ROUND | TOGETHER, ROUND].map((flags, index) => [20 + index, place(10 + 50 * index, `/FT /Btn /T (a) /Ff ${flags} /Opt [(only)] ${DRAWN}`, 20)]);
    const { again } = await saved(formFile(Object.fromEntries(two)), ({ widgets }) => ({ [widgets[1]!.field]: widgets[1]!.id }));
    expect(shownOn(again)).toEqual([true, true]);
  });

  test('takes those along that go with it, also if only they have a drawing for being on', async () => {
    const field = { 20: '<< /FT /Btn /T (a) /Kids [21 0 R 22 0 R] >>', 21: place(10, '/Parent 20 0 R /AS /#D0 /AP << /N << /Off 11 0 R >> >>', 20), 22: place(60, '/Parent 20 0 R /AS /Off /AP << /N << /#D0 10 0 R /Off 11 0 R >> >>', 20) };
    const { doc, again } = await saved(formFile(field), ({ widgets }) => ({ a: widgets[0]!.id }));
    expect([21, 22].map((id) => String(objectOf(doc, { id: `${id}R` }).get(PDFName.of('AS'))))).toEqual(['/#D0', '/#D0']);
    expect(shownOn(again)).toEqual([true, true]);
  });

  test('with two drawings for being on gets the one that was seen', async () => {
    const box = place(10, '/FT /Btn /T (a) /AP << /N << /A 12 0 R /Yes 10 0 R /Off 11 0 R >> >>', 20);
    const { pdf, doc } = await saved(formFile({ 20: box }), ({ widgets }) => ({ a: widgets[0]!.id }));
    expect((pdf.widgets[0] as ButtonWidget).onValue).toBe('Yes');
    expect(String(objectOf(doc, pdf.widgets[0]!).get(PDFName.of('AS')))).toBe('/Yes');
  });
});
