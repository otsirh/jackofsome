import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString } from '@cantoo/pdf-lib';
import { steer } from '@jackofsome/kit';
import { expect, vi } from 'vitest';
import { any, promise, several, type Next } from '../../../packages/kit/test/promise.ts';
import { changedDots, FEW, letErrorsGo, show, type Shown } from '../../../packages/pdf/test/rich.ts';
import { inCells } from '../src/engine/cells.ts';
import { fieldText, plainText } from '../src/engine/characters.ts';
import { UnsupportedCharactersError } from '../src/engine/export.ts';
import { idIn } from '../src/engine/fields.ts';
import { lettersIn } from '../src/engine/letters.ts';
import { openPdf, type OpenedPdf } from '../src/engine/open.ts';
import { isOn, optionFor } from '../src/engine/read.ts';
import { compose } from '../src/engine/scripts.ts';
import { fitText, MIDDLE, sizeInCells } from '../src/engine/text.ts';
import type { ButtonWidget, ChoiceWidget, FieldValue, FieldValues, Rect, TextWidget, Widget } from '../src/engine/types.ts';
import { TextWriter } from '../src/engine/writer.ts';
import { fill, formFile, isButton, looksOf, numberOf, reopen, type Written } from './filled-forms.ts';
import { loadFont } from './font-files.ts';

vi.spyOn(console, 'warn').mockImplementation(() => {});
letErrorsGo();

/*
 * What a form can say of a field, each time with the plainest first. Objects 7 to 14 are the drawings and the value that these
 * ask for, and 99 is nothing.
 */
const unicode = (text: string) => `<FEFF${Array.from({ length: text.length }, (_, at) => text.charCodeAt(at).toString(16).padStart(4, '0')).join('')}>`;
const utf8 = (text: string) => `<${Buffer.from(`\ufeff${text}`).toString('hex')}>`;
const turnedRound = (text: string) => `<FFFE${Buffer.from(text, 'utf16le').toString('hex')}>`;

const VALUES = [
  '', '/V (Old)', '/DV (At first)', '/V (Two\\nlines)', '/V (a\\rb)', '/V (a\\r\\nb)', '/V /Name', '/V /J#fcrgen', `/V ${unicode('Стар текст')}`,
  `/V ${turnedRound('Иван')}`, `/V ${utf8('Мария')}`, '/V 12', '/V null', '/V [(a) (b)]', '/V 13 0 R', `/V ${unicode('\x1bde\x1bJürgen')}`, '/V ()',
  '/V (An answer that is far longer than the field that it is in, and than any limit)', '/V <FEFF0041D83D>', '/V <FEFF004100>', '/V <EFBBBF41FF>',
  '/V (x\\001y\\011z)', '/V (Rich) /RV (<body><p>Rich</p></body>)', `/V ${unicode('\u05e9\u05dc\u05d5\u05dd 12')}`, `/V ${unicode('e\u0301a\u0306')}`, '/V (\\200 \\240)',
];
const STYLES = [
  '', '/DA (/Helv 12 Tf 0 g)', '/DA (/Helv 0 Tf 0 g)', '/DA (0.2 0.4 0.6 rg /Helv 9 Tf)', '/DA (/Helv 10 Tf 0 1 1 0 k)', '/DA (/Gone 300 Tf 0.5 g)',
  '/DA (/Helv 0.4 Tf 1 0 0 rg)', '/DA (/Helv 14 Tf 50 Tz 3 Tc 3 Tr 2 0 0 2 5 5 Tm 0 0 1 rg)', '/DA (q /Helv 20 Tf 1 0 0 rg Q /Helv 8 Tf)', '/DA /Helv',
  '/DA (nonsense)', '/DA ()', '/DA (/Helv -12 Tf 0 g)', '/DA (1 0 0 RG /Helv 11 Tf)', '/DA (/Helv 12 Tf 255 0 0 rg)', '/DA (/Helv 11 Tf 0 0 1 rg q)',
  '/DA (Tf /Helv 13 Tf 0 g 0 0 rg)',
];
const SIDES = ['', '/Q 1', '/Q 2', '/Q 0', '/Q 3', '/Q /x', '/Q 1.5'];
const LIMITS = ['', '/MaxLen 4', '/MaxLen 12', '/MaxLen 0', '/MaxLen 1', '/MaxLen 900', '/MaxLen -3', '/MaxLen 4.5', '/MaxLen /x'];
const FRAMES = [
  '', '/MK << /BC [0 0 1] >>', '/MK << /BG [1 1 0.8] >>', '/MK << /BC [0] /BG [0.9] /R 90 >>', '/MK << /R 180 >>', '/MK << /BC [1 0 0] /R 270 >>', '/MK << /R 45 >>',
  '/MK << /R -90 >>', '/Rotate 90', '/MK << /BC [] /BG [0 0 0 0] >>', '/MK 7', '/MK << /R 450.0 /BC [0 1 0 0] >>', '/MK << /R /x >>',
];
const BORDERS = [
  '', '/BS << /W 2 >>', '/BS << /W 3 /S /B >>', '/BS << /W 1 /S /I >>', '/BS << /W 2 /S /U >>', '/BS << /W 1 /S /D /D [3 2] >>', '/BS << /W 0 >>', '/Border [0 0 2]',
  '/Border [0 0 0]', '/Border [0 0 1 [2 1]]', '/BS << /W 30 >>', '/BS << /W -1 >>', '/Border [5 5 1]', '/BS << /S /B >>', '/BS 5',
];
const DRAWINGS = [
  '', '/AP << /N 7 0 R >>', '/AP << /N 8 0 R >>', '/AP << /N 9 0 R >>', '/AP << /N << /Off 7 0 R >> >>', '/AP << >>', '/AP << /N 99 0 R >>', '/AP 7 0 R',
  '/AP << /D 7 0 R /R 7 0 R /N 7 0 R >>', '/AP << /N 14 0 R >>',
];
/** Several lines, cells, rich text, no scrolling, required, for a file, for a password, and one that nobody can fill in. */
const TEXT_FLAGS = [1 << 12, 1 << 24, 1 << 25, 1 << 23, 2, 1 << 20, 1 << 13, 1];
/** A dropdown, one that takes other texts, several at once, sorted, and one that nobody can change. */
const CHOICE_FLAGS = [1 << 17, (1 << 17) | (1 << 18), 1 << 21, 1 << 19, 1];
const OPTIONS = [
  '/Opt [(One) (Two) (Three)]', '/Opt [[(1) (One)] [(2) (Two)] [(3) (Three)]]', '/Opt [(Same) (Same) (Other)]', '/Opt [[(a) (Same)] [(b) (Same)]]',
  '/Opt [[(a) (One)] [(a) (Two)]]', '/Opt [1 2 3]', '/Opt [/A /B]', '/Opt [[(x)] [(y) (Why)]]', '/Opt [() (One)]', '/Opt []', '', '/Opt [[(0) (1)] [(1) (2)] [(2) (3)]]',
  `/Opt [[${unicode('\x1bde\x1bD')} ${unicode('\x1ben\x1bGermany')}] [(F) (France)]]`, `/Opt [${unicode('България')} ${turnedRound('Ελλάδα')} ${utf8('Ísland')}]`,
  `/Opt [${Array.from({ length: 30 }, (_, index) => `(Number ${index})`).join(' ')}]`, '/Opt [(Two\\nlines) (Next)]', '/Opt [<FEFF0041D83D> <EFBBBF41FF> (B)]', '/Opt [[(a) (A)] (b) [] [(c) 5]]',
];
const CHOSEN = ['', '/V (Two)', '/V (2)', '/V [(1) (2)]', '/V (Unknown)', '/V /A', '/I [1]', '/I [0 1] /V (One)', '/I [9]', '/I [] /V (b)', '/DV (Two)', '/V (Same)', '/V (1)'];
const STATES = [
  '/Yes 10 0 R /Off 11 0 R', '/Yes 10 0 R', '/1 10 0 R /Off 11 0 R', '/0 10 0 R', '/#D0 10 0 R /Off 11 0 R', '/On#20it 10 0 R', '/Off 11 0 R',
  '/Yes 99 0 R /Off 11 0 R', '/Yes 10 0 R /Off 99 0 R', '/Yes << >>', '',
];
const ON = ['', '/V /Yes', '/V /Off', '/V /1', '/V (Yes)', '/V /A', '/V /0', '/V /#D0', '/DV /Yes'];
const SHOWN = ['', '/AS /Off', '/AS /Yes', '/AS /1', '/AS /A', '/AS /0', '/AS /#D0', '/AS /Other'];
const EXPORTED = ['', '', '', '/Opt [(first) (second) (third)]', '/Opt [(same) (same)]', '/Opt [(only)]'];
/** What is drawn in a button, and how it is turned. */
const MARKS = ['', '/MK << /CA (4) >>', '/MK << /CA (l) /BC [0] /BG [1] >>', '/MK << /R 90 /CA (8) >>'];
const SIZES: [number, number][] = [[120, 20], [200, 50], [60, 60], [20, 100], [30, 8], [6, 14], [250, 12], [4, 4], [100, 1.5], [0.5, 20], [260, 100]];
const NAMES = ['', '', '', '', '/T (same)', '/T (same)', '/T ()', '/T 5', `/T ${unicode('Име')}`, '/T (a.b)', '/T (constructor)', '/T (group.x)'];
const PAGES = ['', '/Rotate 90', '/Rotate 180', '/Rotate 270', '/UserUnit 2', '/Rotate 90 /UserUnit 1.5', '/Rotate -90'];
const TEXTS = [
  'Ab', 'Иван Петров', 'two\nlines', '', 'The tenant pays the rent by bank transfer on the first working day of every month, with the costs for water.', 'العربية 123', 'שלום עולם',
  'हिन्दी में', 'ไทยนี้ดี', 'cafe\u0301 и\u0306', 'a\tb', '12 345,67 €', '  spaced  out ', 'VeryLongWordWithoutAnySpaceThatHasNoRoomAnywhereInALowField', '✓ ★ ∅', '(paren\\ <b>',
  'one\n\n\ntwo\n', 'ﬁn ½ №', 'a\u00a0b\u00adc\u200bd', 'Ab שלום 12 cd', '\u0645\u064f\u062d\u064e\u0645\u064e\u0651\u062f', 'a🦊b', 'Ünï-çødé “q”', '\r\nx\ry', '王伟', '1',
];

interface Field {
  kind: string;
  /** What stands in the object above it, if there is one, in its own, and in each of its places. A single place can be the same object. */
  above: string | null;
  own: string;
  places: string[];
  isOne: boolean;
  /** Whether the form lists it, and the page. */
  listed: 'by both' | 'by the page' | 'by the form';
  isLeft: boolean;
  text: string;
  /** Which of the options or of the buttons. */
  picks: number[];
}
interface Made {
  page: string;
  /** Where the page begins. */
  from: [number, number];
  form: string;
  lock: number;
  fields: Field[];
}

const WIDTH = 280;
/** Each place has so much height to itself. */
const ROW = 104;

function makeField(next: Next, index: number, from: [number, number], rows: { used: number; names: Map<string, string> }): Field {
  const kind = any(next, ['text', 'text', 'text', 'choice', 'choice', 'box', 'round']);
  const hasAbove = next(4) === 3;
  const [above, own]: [string[], string[]] = [[], []];
  const places = Array.from({ length: kind === 'round' ? 1 + next(3) : 1 + (next(4) === 3 ? 1 : 0) }, (): string[] => []);
  const put = (what: string) => void (what && (hasAbove && next(3) === 2 ? above : own).push(what));
  /** One of them for the field, or for a place of its own. */
  const some = (list: string[], own = 3) => places.forEach((place) => place.push(any(next, list)), next(own));
  // Round buttons and a box of one name are two fields, and nobody can say which of them that name is about.
  const name = any(next, NAMES);
  const first = kind === 'round' || kind === 'box' ? rows.names.get(name) ?? kind : kind;
  if (first === 'round' || first === 'box') rows.names.set(name, first);
  own.push((first === kind && name) || `/T (f${index})`);
  const flags = (list: number[]) => `/Ff ${several(next, 2, () => any(next, list)).reduce((all, flag) => all | flag, 0)}`;
  if (kind === 'text' || kind === 'choice') {
    put(kind === 'text' ? '/FT /Tx' : '/FT /Ch');
    put(flags(kind === 'text' ? TEXT_FLAGS : CHOICE_FLAGS));
    put(any(next, STYLES));
    put(any(next, SIDES));
    const held = any(next, kind === 'text' ? VALUES : CHOSEN);
    const more = any(next, kind === 'text' ? LIMITS : OPTIONS);
    // Of two names for the same value the screen shows the first one, and the file goes on saying which one it was.
    put(more.includes('(a) (Two)') && held.includes('(Two)') ? '' : held);
    put(more);
    some(FRAMES);
    some(BORDERS);
    some(DRAWINGS);
    // What belongs to the field can also be said by one of its places.
    if (next(6) === 5) places.at(-1)!.push(any(next, [...STYLES, ...SIDES, '/Ff 4096', '/Ff 0']));
  } else {
    put('/FT /Btn');
    put(kind === 'box' ? '/Ff 0' : `/Ff ${(1 << 15) | any(next, [0, 1 << 14, 1 << 25])}`);
    // What a group of other fields holds is not about the button.
    own.push(any(next, ON));
    put(any(next, EXPORTED));
    const states = [...above, ...own].some((part) => part.startsWith('/Opt')) ? STATES.slice(0, 3) : STATES;
    // Of those that go together, one cannot be on and the next one off.
    const isTogether = own.concat(above).some((part) => part === `/Ff ${(1 << 15) | (1 << 25)}`);
    for (const place of places) place.push(`/AP << /N << ${any(next, states)} >> >>`, isTogether ? '' : any(next, SHOWN), any(next, MARKS), any(next, BORDERS));
  }
  for (const place of places) {
    const [width, height] = kind === 'text' || kind === 'choice' ? any(next, SIZES) : any(next, [[14, 14], [40, 12], [3, 3]] as const);
    const [x, y] = [from[0] + any(next, [10, 10, 10, 10, -0.3 * width]), from[1] + 2 + ROW * rows.used++];
    place.push(any(next, [`/Rect [${x} ${y} ${x + width} ${y + height}]`, `/Rect [${x} ${y} ${x + width} ${y + height}]`, `/Rect [${x + width} ${y + height} ${x} ${y}]`]));
    // By what each button is called in `/Opt` nobody could tell which ones go together, if some of them cannot be seen.
    const isNamed = [...above, ...own].some((part) => part.startsWith('/Opt') && kind !== 'choice');
    place.push(any(next, ['/F 4', '/F 4', '/F 4', '/F 4', '', '/F 2', '/F 32'].slice(0, isNamed ? 5 : 7)));
  }
  return {
    kind, above: hasAbove ? above.join(' ') : null, own: own.join(' '), places: places.map((place) => place.filter(Boolean).join(' ')), isOne: places.length === 1 && next(3) < 2,
    listed: any(next, ['by both', 'by both', 'by both', 'by the page', 'by the form']), isLeft: next(4) === 3, text: any(next, TEXTS), picks: several(next, 2, () => next(3)),
  };
}

const make = (next: Next): Made => {
  const from = any<[number, number]>(next, [[0, 0], [0, 0], [50, -20]]);
  const rows = { used: 0, names: new Map<string, string>() };
  return {
    page: any(next, PAGES), from,
    form: [any(next, ['', '', '/NeedAppearances true']), any(next, STYLES), any(next, SIDES)].join(' '),
    lock: any(next, [0, 0, 0, 0, 2, 3, 4, 5]),
    fields: several(next, 3, (index) => makeField(next, index, from, rows), 1),
  };
};

/** The form as a file. */
function fileOf({ page, from: [left, bottom], form, lock, fields }: Made): File {
  const objects: Record<number, string> = {};
  const [listed, onPage]: [number[], number[]] = [[], []];
  for (const [index, { above, own, places, isOne, listed: by }] of fields.entries()) {
    const first = 20 + 10 * index;
    const ids = isOne ? [first + 1] : places.map((_, at) => first + 2 + at);
    const parent = above === null ? '' : `/Parent ${first} 0 R`;
    const widget = (at: number) => `/Type /Annot /Subtype /Widget /P 3 0 R ${places[at]}`;
    if (above !== null) objects[first] = `<< /T (group) /Kids [${first + 1} 0 R] ${above} >>`;
    objects[first + 1] = `<< ${parent} ${own} ${isOne ? widget(0) : `/Kids [${ids.map((id) => `${id} 0 R`).join(' ')}]`} >>`;
    if (!isOne) for (const [at, id] of ids.entries()) objects[id] = `<< /Parent ${first + 1} 0 R ${widget(at)} >>`;
    if (by !== 'by the page') listed.push(above === null ? first + 1 : first);
    if (by !== 'by the form') onPage.push(...ids);
  }
  const rows = fields.reduce((all, { places }) => all + places.length, 0);
  return formFile(objects, {
    form, page, listed, onPage, box: [left, bottom, left + WIDTH, bottom + ROW * rows],
    ...(lock && { lock: { revision: lock as 2 | 3 | 4 | 5, user: '', owner: 'owner' } }),
  });
}

/** What somebody enters in this form: a box lets no more in than the field takes, and a list only what it has. */
function entered({ fields }: Made, pdf: OpenedPdf, later = 0): FieldValues {
  const { widgets } = pdf;
  const changes: Record<string, FieldValue> = {};
  for (const widget of widgets) {
    const field = fields[Math.floor((numberOf(widget) - 20) / 10)]!;
    if (field.isLeft || widget.readOnly || widget.field in changes) continue;
    const [first = 0, second = 0] = field.picks.map((pick) => pick + later);
    if (isButton(widget)) {
      const own = widgets.filter((other) => other.field === widget.field);
      changes[widget.field] = first === 0 ? '' : own[(first - 1) % own.length]!.id;
    } else if (widget.kind === 'choice') {
      const known = widget.options.map(({ value }) => value).filter((value) => widget.multiple || value);
      // What the field holds besides its options is one more of them, for as long as it is chosen.
      const values = [...(widget.multiple ? (pdf.values[widget.field] as string[]).filter((value) => !known.includes(value)) : []), ...known];
      const picked = field.picks.length === 0 || values.length === 0 ? [] : [first, ...(widget.multiple ? [second] : [])].map((pick) => values[pick % values.length]!);
      // In the order in which they stand in the list.
      changes[widget.field] = [...new Set(values)].filter((value) => picked.includes(value));
    } else if (widget.kind === 'text') {
      const text = TEXTS[(TEXTS.indexOf(field.text) + later) % TEXTS.length]!;
      const asked = widget.options?.length && first > 0 ? any(() => first % widget.options!.length, widget.options).label : text;
      const typed = fieldText(widget, asked);
      const letters = lettersIn(typed);
      while (widget.maxLength > 0 && (widget.comb ? letters.length : letters.join('').length) > widget.maxLength) letters.pop();
      changes[widget.field] = widget.maxLength > 0 ? letters.join('') : typed;
    }
  }
  return changes;
}

const writing = (async () => TextWriter.create(await PDFDocument.create(), loadFont, 'en'))();

/** What stands in the box on the screen: each line, and where it is. */
async function onScreen(widget: TextWidget, value: string): Promise<Written[]> {
  const writer = await writing;
  await writer.prepare([value]);
  const { width, height, align, maxLength, multiline } = widget;
  const laidOut = (line: string) => writer.layout(line, value);
  const share = { left: 0, center: 0.5, right: 1 }[align];
  if (widget.comb) {
    const letters = inCells(value, maxLength, 2 * share).map(({ text, cell }) => ({ text, cell, line: laidOut(text) }));
    const size = sizeInCells(widget, width / maxLength, letters.map(({ line }) => ({ width: line.width, ...writer.reach(line) })));
    return letters.map(({ text, cell, line }) => {
      const left = ((cell + 0.5) * width) / maxLength - (line.width * size) / 2;
      return { text, left, right: left + line.width * size, baseline: height / 2 + MIDDLE * size, size };
    });
  }
  const fit = fitText(widget, fieldText({ maxLength: 0, multiline }, value), (line) => laidOut(line).width, (line) => writer.reach(laidOut(line)));
  return fit.paragraphs.flatMap(steer).map((text, index) => {
    const line = laidOut(text);
    const free = width - 2 * fit.side - line.width * fit.size;
    const left = fit.side + free * (free > 0 ? share : Number(line.rtl));
    return { text, left, right: left + line.width * fit.size, baseline: fit.top + (index + 0.5) * fit.lineHeight + MIDDLE * fit.size, size: fit.size };
  });
}

/** The rows of a list, and which of them are marked. What the form does not know comes first, as on the screen. */
function rowsOf({ options, multiple }: ChoiceWidget, chosen: string[], hasOptions: boolean): { text: string; isMarked: boolean }[] {
  const known = hasOptions ? options : [];
  const all = [...chosen.filter((value) => !known.some((option) => option.value === value)).map((value) => ({ value, label: value })), ...known];
  return all.map(({ value, label }, index) => ({ text: lettersOf(label), isMarked: chosen.includes(value) && (multiple || all.findIndex((other) => other.value === value) === index) }));
}

/** The letters of a text, whatever their order: a font joins some of them, and a line from the right is written from the left. */
const lettersOf = (text: string) => Array.from(compose(plainText(text)).normalize('NFKC').replace(/[\s\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, '')).sort().join('');
const bare = (text: string) => plainText(text).replace(/\s/g, '');
const isPlain = (text: string) => /^[\x20-\x7e\u0400-\u04ff]*$/.test(text);

/** The drawing that a button shows in the file. */
function drawingOf(doc: PDFDocument, id: number): { state: string; drawing: string | undefined; all: Record<string, string> } {
  const dict = doc.context.lookup(PDFRef.of(id), PDFDict);
  const state = (dict.lookup(PDFName.of('AS')) as PDFName | undefined)?.decodeText() ?? 'Off';
  const normal = (dict.lookup(PDFName.of('AP')) as PDFDict | undefined)?.lookup(PDFName.of('N'));
  const all = Object.fromEntries(normal instanceof PDFDict ? normal.entries().flatMap(([name, ref]) => {
    const drawn = doc.context.lookup(ref);
    return drawn instanceof PDFRawStream ? [[name.decodeText(), Buffer.from(drawn.getContents()).toString('latin1')]] : [];
  }) : []);
  return { state, drawing: all[state], all };
}

const isOnUndrawn = (place: string): boolean => {
  const [, state] = /\/AS \/(\S+)/.exec(place) ?? [];
  return state !== undefined && state !== 'Off' && !place.includes(`/${state} 1`);
};

/** What a field holds for pdf-lib: that is the value which is nearest above this place. */
function heldBy(doc: PDFDocument, id: number): string[] {
  let dict: PDFDict | undefined = doc.context.lookup(PDFRef.of(id), PDFDict);
  while (dict && !dict.lookup(PDFName.of('V'))) dict = dict.lookupMaybe(PDFName.of('Parent'), PDFDict);
  const value = dict?.lookup(PDFName.of('V'));
  return (value instanceof PDFArray ? value.asArray() : value ? [value] : []).map((one) =>
    (one instanceof PDFName || one instanceof PDFString || one instanceof PDFHexString ? one.decodeText() : String(one)));
}

/** What each field holds and shows. */
async function stateOf(pdf: OpenedPdf): Promise<unknown[]> {
  const looks = await looksOf(await pdf.doc.getPage(1), pdf.widgets);
  return pdf.widgets.map((widget) => {
    const value = pdf.values[widget.field]!;
    if (isButton(widget)) return [widget.rect, isOn(widget, pdf.widgets.find(({ id }) => id === value) as ButtonWidget | undefined)];
    const { lines, colors, chosen } = looks.get(widget.id) ?? { lines: [], colors: new Set(), chosen: 0 };
    return [widget.rect, { value, lines: lines.map((line) => Object.values(line).map((one) => (typeof one === 'number' ? Math.round(one * 10) / 10 : one)).join(' ')), colors: [...colors], chosen }];
  });
}

/** Without what lies in these places. */
function without({ width, height, dots }: NonNullable<Shown['pages'][number]>, places: Rect[]) {
  const rest = dots.slice();
  for (const rect of places) {
    for (let y = Math.max(0, Math.floor(rect.y) - 2); y < Math.min(height, rect.y + rect.height + 2); y++) {
      const from = (y * width + Math.max(0, Math.floor(rect.x) - 2)) * 4;
      rest.fill(0, from, Math.max(from, (y * width + Math.min(width, Math.ceil(rect.x + rect.width) + 2)) * 4));
    }
  }
  return { text: '', width, height, dots: rest };
}

promise('a field holds and shows what was filled in, as it was on the screen, and all others stay as they were', {
  rounds: 250,
  make,
  keep: async (made) => {
    const file = fileOf(made);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdf = await openPdf(file);
    const closing = [pdf];
    try {
      const changes = entered(made, pdf);
      const page = await pdf.doc.getPage(1);
      const about = new Map((await page.getAnnotations()).map((data: { id: string }) => [data.id, data as { id: string; defaultAppearanceData?: { fontSize: number; fontColor: Uint8ClampedArray }; borderStyle: { width: number } }]));
      const isUnknown = Object.values(changes).some((value) => value.includes('🦊'));
      const saved = await fill(pdf, changes).catch((error: unknown) => {
        if (isUnknown && error instanceof UnsupportedCharactersError && error.characters.join() === '🦊') return null;
        throw error;
      });
      if (!saved) return;
      expect(isUnknown).toBe(false);
      const again = await reopen(saved);
      closing.push(again);
      const looks = await looksOf(await again.doc.getPage(1), again.widgets);
      const [before, after] = await Promise.all([bytes, saved].map((file) => PDFDocument.load(file, { ignoreEncryption: true, updateMetadata: false })));
      const said = (widget: Widget) => JSON.stringify(made.fields[Math.floor((numberOf(widget) - 20) / 10)]);
      const isAnew = /NeedAppearances/.test(made.form) && Object.keys(changes).length > 0;
      for (const widget of pdf.widgets) {
        const found = again.widgets.find(({ id }) => id === idIn(saved, widget));
        expect(found?.kind).toBe(widget.kind);
        const [value, held] = [changes[widget.field] ?? pdf.values[widget.field]!, again.values[found!.field]!];
        const isChanged = widget.field in changes;
        const look = looks.get(found!.id);
        if (isButton(widget)) {
          const isIt = isOn(widget, pdf.widgets.find(({ id }) => id === value) as ButtonWidget | undefined);
          // The value of a field can name one button, while another one says that it is on and has no drawing for that. Once it has
          // got one in the new file, nobody can tell which of them it is.
          if (!isChanged && isAnew && made.fields[Math.floor((numberOf(widget) - 20) / 10)]!.places.some(isOnUndrawn)) continue;
          expect([widget.id, isOn(found as ButtonWidget, again.widgets.find(({ id }) => id === held) as ButtonWidget | undefined)]).toEqual([widget.id, isIt]);
          if (!isChanged) continue;
          const now = drawingOf(after!, numberOf(found!));
          expect([now.state !== 'Off', now.drawing !== undefined || !isIt]).toEqual([isIt, true]);
          // Boxes that go together can have drawings of different names. The field holds the name of one that is on.
          const on = again.widgets.filter(({ field }) => field === found!.field).map((one) => drawingOf(after!, numberOf(one)).state).filter((state) => state !== 'Off');
          if (isIt && made.lock === 0) expect(on).toContain(heldBy(after!, numberOf(found!))[0]);
          // The file's own drawing of that state.
          if (made.lock === 0 && now.state in drawingOf(before!, numberOf(widget)).all) expect(now.drawing).toBe(drawingOf(before!, numberOf(widget)).all[now.state]);
          continue;
        }
        if (widget.kind === 'password' || widget.kind === 'signature') continue;
        const meant = widget.kind === 'text' ? optionFor(widget, value as string)?.label ?? value : value;
        expect(held).toEqual(meant);
        // Another program reads the same. It gets what an option stands for. In a locked file it would need the password first.
        const inFile = widget.kind === 'text' ? optionFor(widget, value as string)?.value ?? value : value;
        if (isChanged && made.lock === 0) expect(heldBy(after!, numberOf(found!)).filter(Boolean)).toEqual([inFile].flat().filter(Boolean));
        if (!isChanged && !isAnew) continue;
        const style = about.get(widget.id)!;
        const letters = look?.lines ?? [];
        const isSeen = widget.rect.width > 1 && widget.rect.height > 1;
        if (widget.kind === 'choice' && widget.list) {
          const rows = rowsOf(widget, value as string[], !/Opt \[\]/.test(said(widget)) && /Opt/.test(said(widget)));
          const seen = letters.map(({ text }) => lettersOf(text)).filter(Boolean);
          // Some rows of it, from the top or from what is chosen. That one has to be among them.
          const first = rows.find(({ isMarked }) => isMarked) ?? rows[0];
          const parts = rows.map((_, from) => rows.slice(from).filter(({ text }) => text).slice(0, seen.length));
          const isThere = !first || parts.some((part) => part.map(({ text }) => text).join() === seen.join() && (part.includes(first) || !first.text));
          if (isSeen && Math.min(widget.rect.width, widget.rect.height) > 9) expect([seen, isThere]).toEqual([seen, true]);
          if (isSeen && seen.length === rows.length) expect(look?.chosen ?? 0).toBe(rows.filter(({ isMarked }) => isMarked).length);
          continue;
        }
        const text = widget.kind === 'choice' ? widget.options.find((option) => option.value === (value as string[])[0])?.label ?? (value as string[])[0] ?? '' : meant as string;
        if (widget.kind === 'choice') {
          expect(lettersOf(letters.map((line) => line.text).join(''))).toBe(lettersOf(text));
          continue;
        }
        const expected = (await onScreen(widget, text)).filter((line) => lettersOf(line.text));
        const shown = letters.filter((line) => lettersOf(line.text));
        expect(shown.map((line) => lettersOf(line.text))).toEqual(expected.map((line) => lettersOf(line.text)));
        for (const [index, line] of shown.entries()) {
          const plan = expected[index]!;
          if (isPlain(plan.text)) expect(bare(line.text)).toBe(bare(plan.text));
          for (const side of ['left', 'right', 'baseline', 'size'] as const) expect([widget.id, side, Math.abs(line[side] - plan[side]) < 0.6 ? plan[side] : line[side]]).toEqual([widget.id, side, plan[side]]);
        }
        if (shown.length > 0) {
          const asked = `#${Array.from(style.defaultAppearanceData?.fontColor ?? [0, 0, 0], (one) => one.toString(16).padStart(2, '0')).join('')}`;
          expect([...look!.colors]).toEqual([asked]);
        }
      }
      // All the rest of the page. Where the file leaves its fields to readers, there is nothing of its own to compare with.
      const view = page.getViewport({ scale: 1 });
      const filled = new Set(pdf.widgets.filter(({ field }) => field in changes).map((widget) => Math.floor(numberOf(widget) / 10)));
      // Also those places of a field that nobody can write in.
      const touched = (await page.getAnnotations() as { id: string; rect: number[] }[]).filter(({ id }) => isAnew || filled.has(Math.floor(Number.parseInt(id, 10) / 10))).map(({ rect }) => {
        const [[x1, y1], [x2, y2]] = [view.convertToViewportPoint(rect[0]!, rect[1]!), view.convertToViewportPoint(rect[2]!, rect[3]!)] as [number[], number[]];
        return { x: Math.min(x1!, x2!), y: Math.min(y1!, y2!), width: Math.abs(x2! - x1!), height: Math.abs(y2! - y1!) };
      });
      const [old, now] = [await show(bytes), await show(saved)].map((shown) => shown!.pages[0]!);
      expect(changedDots(without(old!, touched), without(now!, touched))).toBeLessThanOrEqual(FEW);
    } finally {
      for (const { close } of closing) close();
    }
  },
});

promise('filled in once more, a form is the same as one that was filled in like that at once', {
  rounds: 80,
  make,
  keep: async (made) => {
    const pdf = await openPdf(fileOf(made));
    const closing = [pdf];
    const reopened = async (bytes: Uint8Array) => {
      const again = await reopen(bytes);
      closing.push(again);
      return again;
    };
    try {
      const [first, second] = [entered(made, pdf), entered(made, pdf, 1)];
      if ([first, second].some((changes) => Object.values(changes).some((value) => value.includes('🦊')))) return;
      const saved = await fill(pdf, first);
      const once = await reopened(saved);
      // In the saved file the same field can have another name.
      const then = Object.fromEntries(pdf.widgets.flatMap((widget) => {
        const value = second[widget.field];
        const found = once.widgets.find(({ id }) => id === idIn(saved, widget))!;
        return value === undefined ? [] : [[found.field, isButton(widget) && value !== '' ? idIn(saved, { id: value as string }) : value]];
      }));
      const [twice, atOnce] = [await reopened(await fill(once, then)), await reopened(await fill(pdf, second))];
      expect(await stateOf(twice)).toEqual(await stateOf(atOnce));
    } finally {
      for (const { close } of closing) close();
    }
  },
});
