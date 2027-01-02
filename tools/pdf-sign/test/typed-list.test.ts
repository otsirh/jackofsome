import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { AnnotationMode, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Outside a page pdf.js has no worker to start. With the worker's code at hand it does the work itself.
import '../../../packages/pdf/test/ownWorker.ts';
import { expect, test, vi } from 'vitest';
import { rawPdf } from '../../../packages/e2e/src/samples/rawPdf.ts';
import { exportPdf, UnsupportedCharactersError } from '../src/engine/export.ts';
import { writtenTexts } from '../src/engine/needed.ts';
import { openPdf, type OpenedPdf } from '../src/engine/open.ts';
import { optionFor } from '../src/engine/read.ts';
import type { TextWidget } from '../src/engine/types.ts';

vi.stubGlobal('document', { baseURI: 'https://jackofsome.example/' });
const font = new Uint8Array(readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf')));

const [READ_ONLY, MENU, TAKES_OTHERS] = [1, 1 << 17, 1 << 18];
const TOWNS = '[[(1) (Sofia)] [(2) (Varna)]]';

/** A form with a list of towns that holds this. The file has no drawing of it. */
function form(value: string, { flags = MENU | TAKES_OTHERS, options = TOWNS, more = '' } = {}): File {
  const { name, bytes } = rawPdf('form.pdf', {
    1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R] /DA (/Helv 0 Tf 0 g) ${more} >> >>`,
    2: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 400 400] >>',
    3: '<< /Type /Page /Parent 2 0 R /Annots [4 0 R] >>',
    4: `<< /Type /Annot /Subtype /Widget /F 4 /Rect [100 300 300 320] /FT /Ch /T (town) /Ff ${flags} /Opt ${options} /V ${value} >>`,
  });
  return new File([new Uint8Array(bytes)], name);
}

const fill = (pdf: OpenedPdf, town: string | string[]) => exportPdf({ ...pdf, changes: { town }, items: [], loadFont: async () => font, lang: 'en' });

/** What the field holds in the file, and the letters that are drawn in it. */
async function heldIn({ doc }: OpenedPdf): Promise<[value: string[], drawn: string]> {
  const page = await doc.getPage(1);
  const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: AnnotationMode.ENABLE });
  const drawn = fnArray.flatMap((command, index) => (command === OPS.showText ? (argsArray[index] as [{ unicode?: string }[]])[0].map(({ unicode = '' }) => unicode) : []));
  return [(await page.getAnnotations())[0].fieldValue, drawn.join('')];
}
const filled = async (source: File, town: string | string[]) => heldIn(await openPdf(new File([new Uint8Array(await fill(await openPdf(source), town))], 'filled.pdf')));

test('a list that takes other texts too is a field to write in, and has its options at hand', async () => {
  const options = [{ value: '1', label: 'Sofia' }, { value: '2', label: 'Varna' }];
  for (const [value, shown] of [['(Burgas)', 'Burgas'], ['(2)', 'Varna'], ['(Varna)', 'Varna'], ['null', '']]) {
    const { widgets, values } = await openPdf(form(value!));
    expect(widgets).toMatchObject([{ kind: 'text', width: 200, height: 20, multiline: false, options }]);
    expect(values).toEqual({ town: shown });
  }
});

test.each([
  ['a text of their own', 'Търново', ['Търново'], 'Търново'],
  // The form can keep an option under another word than the one that it shows.
  ['the name of an option', 'Varna', ['2'], 'Varna'],
  // Readers show the name for it, whoever wrote it there and whatever for.
  ['what the form keeps an option under', '2', ['2'], 'Varna'],
  ['nothing any more', '', [], ''],
  // What an input method is still at work on has not been cleaned.
  ['something that cannot be seen', 'Bur\u200bgas\n', ['Burgas'], 'Burgas'],
])('whoever fills it in can write %s', async (_, typed, held, drawn) => {
  expect(await filled(form('(Burgas)'), typed)).toEqual([held, drawn]);
});

// Readers show the name of the first one, whichever was meant. The field has to do so too, as soon as it is left.
test('of two options that stand for the same the first is meant, and one can still write something else', async () => {
  const same = form('(Burgas)', { options: '[[(1) (Varna)] [(1) (Ruse)] [(2) (Sofia)]]' });
  const [widget] = (await openPdf(same)).widgets;
  expect(['Ruse', '1', 'Sofia', 'Pernik', ''].map((text) => optionFor(widget as TextWidget, text)?.label)).toEqual(['Varna', 'Varna', 'Sofia', undefined, undefined]);
  expect(await filled(same, 'Ruse')).toEqual([['1'], 'Varna']);
  expect(await filled(same, 'Pernik')).toEqual([['Pernik'], 'Pernik']);
});

test('a letter that no font has is not lost in it without a word, unless it is in the name of an option', async () => {
  const lost = await fill(await openPdf(form('(Burgas)')), 'Town \u{1f600}').catch((error: unknown) => error);
  expect(lost).toBeInstanceOf(UnsupportedCharactersError);
  expect(lost).toMatchObject({ characters: ['\u{1f600}'], where: { id: '4R', page: 0 } });
  const [value] = await filled(form('(Burgas)', { options: '[[(1) <FEFFD83DDE00>] [(2) (Varna)]]' }), '\u{1f600}');
  expect(value).toEqual(['1']);
});

test('the font for what is typed is fetched ahead, and not the one for what was there', async () => {
  const opened = await openPdf(form('<FEFF0395>', { more: '/NeedAppearances true' }));
  expect(writtenTexts(opened, [], { town: 'Търново' })).toEqual(['Търново']);
  expect(writtenTexts(opened, [], { town: '2' })).toEqual(['Varna']);
});

test.each([
  ['nothing else can be written into it', { flags: MENU }],
  ['it is only there to be read', { flags: MENU | TAKES_OTHERS | READ_ONLY }],
  ['all of it is seen at once', { flags: TAKES_OTHERS }],
  // By what is written nobody could tell which one is meant.
  ['two of its options have the same name', { options: '[[(1) (Varna)] [(2) (Varna)]]' }],
  ['one of its options has no name', { options: '[[(1) ()] [(2) (Varna)]]' }],
  ['one of its options stands for nothing', { options: '[[() (None)] [(2) (Varna)]]' }],
])('a list stays one to choose from, and tells what it holds, if %s', async (_, how) => {
  const { widgets, values } = await openPdf(form('(Burgas)', how));
  expect(widgets.map(({ kind }) => kind)).toEqual(['choice']);
  expect(values).toEqual({ town: ['Burgas'] });
});
