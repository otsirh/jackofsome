import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { isComb } from './text.ts';
import type { ButtonWidget, FieldValue, Matrix, Option, PageInfo, Rect, TextWidget, Widget, WrittenField } from './types.ts';

/** The parts of a pdf.js widget annotation we rely on; its own types say `any`. */
interface PdfjsWidget {
  id: string;
  subtype: string;
  fieldType: 'Tx' | 'Btn' | 'Ch' | 'Sig' | null;
  fieldName: string;
  fieldFlags: number;
  /** An option that is nothing at all has nothing for a value. */
  fieldValue: string | (string | null)[] | null;
  alternativeText: string;
  rect: number[];
  /** By how much the file turns it on its page, against the clock. */
  rotation: number;
  borderStyle: { width: number; style: number };
  borderColor: ArrayLike<number> | null;
  readOnly: boolean;
  /** It says so of a field of any type, but it means something only for a text. */
  password: boolean;
  hidden: boolean;
  /** The layer that it is on, if any. */
  oc?: unknown;
  hasAppearance: boolean;
  /** See `findFilledIn()`. */
  isOnlyInXfa?: boolean;
  textContent?: string[];
  multiLine?: boolean;
  maxLen?: number;
  comb?: boolean;
  textAlignment?: number | null;
  defaultAppearanceData?: { fontSize: number };
  checkBox?: boolean;
  radioButton?: boolean;
  exportValue?: string;
  buttonValue?: string | null;
  options?: { exportValue: string | null; displayValue: string | null }[];
  combo?: boolean;
  multiSelect?: boolean;
  pushButton?: boolean;
  /** Its scripts, by what they run for. */
  actions?: Map<string, string[]> | null;
}

/** What a form can have scripts for that have to do with what is filled in. */
const EVENTS = ['Keystroke', 'Validate', 'Format', 'Calculate', 'Action', 'Mouse Down', 'Mouse Up', 'Blur'];

const RADIOS_IN_UNISON = 1 << 25;
/** Of a list: something else can be written there as well. */
const TAKES_OTHERS = 1 << 18;
/** How pdf.js names the frames that look raised and sunken. */
const BEVELED = 3;
const SUNKEN = 4;

/** What is known of the form already, from the pages before and from the file itself. */
interface Known {
  /** Which field has each key. Kept beside the widgets, because a form may have thousands of them to look through. */
  keys?: Map<string, string>;
  /** The names of the fields for a password. Those that the page itself marks are added. */
  passwords?: Set<string>;
  /** What `tellApart()` says of the fields that have a name in common. */
  apart?: ReadonlyMap<string, string>;
  /** Which layers of the file are to be seen on a screen. */
  layers?: Layers;
  /** Takes the places that a person cannot fill in, and the scripts of the form can: nobody is to write there, or sees them. */
  aside?: Aside;
}

export interface Aside {
  widgets: Widget[];
  values: Record<string, FieldValue>;
  /** Whether any field has a script. */
  hasScripts: boolean;
}

/** pdf.js has a name for this type, but does not hand it out. */
export type Layers = Awaited<ReturnType<PDFDocumentProxy['getOptionalContentConfig']>>;

/** Reads a page's size and adds its form widgets, their current values, and what is written in all of its fields. */
export async function readPage(
  page: PDFPageProxy,
  index: number,
  widgets: Widget[],
  values: Record<string, FieldValue>,
  written: WrittenField[] = [],
  { keys = new Map(widgets.map((widget) => [widget.field, typeOf(widget)])), passwords = new Set(), apart = new Map(), layers, aside }: Known = {},
): Promise<PageInfo> {
  const viewport = page.getViewport({ scale: 1 });

  for (const data of (await page.getAnnotations()) as PdfjsWidget[]) {
    if (data.subtype !== 'Widget' || !data.fieldName) continue;
    if (data.fieldType === 'Tx' && data.password) passwords.add(data.fieldName);
    const isPassword = data.fieldType === 'Tx' && passwords.has(data.fieldName);
    const field = keyOf(data, keys, apart);
    const stored = [data.fieldValue ?? []].flat().map((value) => value ?? '');
    const options = (data.options ?? []).map(({ exportValue, displayValue }) => ({
      value: exportValue ?? displayValue ?? '',
      label: displayValue ?? exportValue ?? '',
    }));
    const shown = stored.map((value) => heldOption(options, value)?.label ?? value);
    const { id, isOnlyInXfa } = data;
    if (data.fieldType === 'Tx' && data.fieldValue && !isPassword) {
      written.push({ id, field, texts: stored, ...(isOnlyInXfa ? { isOnlyInXfa } : { drawn: !data.hasAppearance || data.textContent !== undefined }) });
    } else if (data.fieldType === 'Ch') {
      written.push({ id, field, texts: data.combo ? shown : [rowsIn(options, stored)], ...(isOnlyInXfa && { isOnlyInXfa }) });
    }
    if (aside && !data.pushButton && EVENTS.some((event) => data.actions?.has(event))) aside.hasScripts = true;
    const [left, bottom, right, top] = data.rect as [number, number, number, number];
    const [x1, y1] = viewport.convertToViewportPoint(left, bottom) as [number, number];
    const [x2, y2] = viewport.convertToViewportPoint(right, top) as [number, number];
    const rect: Rect = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
    const [across, down] = [[rect.x, rect.width, viewport.width], [rect.y, rect.height, viewport.height]].map(seenOf);
    // What nobody can see, nobody can fill in: the letters would be missing here, and lie over others in another program.
    const isHidden = data.hidden || layers?.isVisible(data.oc) === false || across! < 1 || down! < 1;
    // pdf.js draws these into the page itself, so an input on top would show them twice. Only a password is not to be seen there.
    const isLocked = data.readOnly && !isPassword && (data.fieldType === 'Tx' || data.fieldType === 'Btn');
    const isAside = isHidden || isLocked;
    if (isAside && !aside) continue;
    const held = isAside ? aside!.values : values;
    const add = (widget: Widget) => (isAside ? aside!.widgets : widgets).push(isHidden ? { ...widget, isHidden } : widget);
    const turn = (viewport.rotation - data.rotation + 360) % 360;
    const base = { id: data.id, field, label: data.alternativeText || data.fieldName, page: index, rect, turn, readOnly: data.readOnly, ...(data.actions?.has('Calculate') && { isTotal: true as const }) };
    // All the places of a field hold the same. So where the first of them takes other texts, the next ones do, whatever they say.
    const takesOthers = data.fieldType === 'Ch' && (held[field] === undefined
      ? data.combo && (data.fieldFlags & TAKES_OTHERS) !== 0 && !data.readOnly && haveOwnNames(options) : typeof held[field] === 'string');

    if (isPassword) {
      add({ ...base, kind: 'password', isFilled: Boolean(data.fieldValue) });
      held[field] ??= '';
    } else if (data.fieldType === 'Tx' || takesOthers) {
      const [across, up] = [right - left, top - bottom];
      const [width, height] = data.rotation % 180 === 0 ? [across, up] : [up, across];
      add({
        ...base,
        kind: 'text',
        width,
        height,
        inset: insetOf(data, Math.min(width, height)),
        unit: page.userUnit,
        multiline: data.multiLine ?? false,
        maxLength: data.maxLen ?? 0,
        comb: isComb(data.comb ?? false, data.maxLen ?? 0, width),
        fontSize: data.defaultAppearanceData?.fontSize ?? 0,
        align: (['left', 'center', 'right'] as const)[data.textAlignment ?? 0] ?? 'left',
        ...(takesOthers && { options }),
        ...(data.fieldValue && data.hasAppearance && data.textContent && data.actions?.has('Format') && { look: data.textContent.join('\n') }),
      });
      held[field] ??= takesOthers ? shown[0] ?? '' : typeof data.fieldValue === 'string' ? data.fieldValue : '';
    } else if (data.checkBox || data.radioButton) {
      const onValue = (data.checkBox ? data.exportValue : data.buttonValue) ?? '';
      // A radio button that has no drawing has no value either, so it cannot be told to have the same one as another.
      const inUnison = !data.radioButton || (onValue !== '' && (data.fieldFlags & RADIOS_IN_UNISON) !== 0);
      const isHeld = onValue !== '' && data.fieldValue === onValue;
      add({ ...base, kind: data.checkBox ? 'checkbox' : 'radio', onValue, inUnison, ...(isHeld && { isHeld }) });
      held[field] ||= isHeld ? data.id : '';
    } else if (data.fieldType === 'Ch') {
      add({ ...base, kind: 'choice', list: !data.combo, multiple: data.multiSelect ?? false, options });
      held[field] ??= stored.map((value) => heldOption(options, value)?.value ?? value);
    } else if (data.fieldType === 'Sig') {
      // An empty field looks the same whichever way it is turned. So on a turned page many forms forget to say that this one is
      // not, and only what is said counts.
      add({ ...base, kind: 'signature', turn: data.rotation === 0 ? 0 : turn });
    }
  }

  return { width: viewport.width, height: viewport.height, transform: viewport.transform as Matrix, ref: page.ref };
}

/** How much of something is on the page that begins here and is so long. */
const seenOf = ([from, length, page]: number[]): number => Math.min(from! + length!, page!) - Math.max(from!, 0);

/** What the frame takes from a field on each side. For the file `frameOf` says it, and a test holds the two together. */
function insetOf({ borderStyle: { width, style }, borderColor }: PdfjsWidget, shorter: number): number {
  const bands = style === BEVELED || style === SUNKEN ? 2 : 1;
  // A frame that has a color and no width is 1 wide.
  const inset = Math.max(0, width || (borderColor ? 1 : 0)) * bands;
  return inset < shorter / 2 ? inset : bands;
}

const TYPES: Record<Widget['kind'], string> = { text: 'Tx', password: 'Tx', checkbox: 'Btn', radio: 'Btn', choice: 'Ch', signature: 'Sig' };

/** What pdf.js calls its type. */
const typeOf = (widget: Widget): string => (widget.kind === 'text' && widget.options ? 'Ch' : TYPES[widget.kind]);

/**
 * Whether the name of each option says which one is meant, and what the file has for it as well. An empty name means an empty
 * field, and nothing else does.
 */
function haveOwnNames(options: Option[]): boolean {
  const named = new Map(options.map(({ label, value }) => [label, value]));
  const kept = new Map(options.map(({ label, value }) => [value, label]));
  return options.every(({ label, value }) => named.get(label) === value && kept.get(value) === label && (label === '') === (value === ''));
}

/**
 * The option that is meant by what is written in a list. Somebody can also write down what the form keeps an option under, and
 * then readers show the name of that option. The screen and the file have to agree on it, so both ask here.
 */
export const optionFor = ({ options = [] }: TextWidget, text: string): Option | undefined =>
  (text === '' ? undefined : options.find(({ label }) => label === text) ?? options.find(({ value }) => value === text));

/**
 * The option that a list holds. Some programs write down the name of it instead of what it stands for. But that can also be the
 * name of another one, as where the first of them is called 1 and stands for 0.
 */
export const heldOption = (options: Option[], value: string): Option | undefined =>
  options.find((option) => option.value === value) ?? options.find(({ label }) => label === value);

/** All the rows of a list as one text. What it holds besides its options comes first, for as long as it is chosen. */
export const rowsIn = (options: Option[], held: string[]): string =>
  [...held.filter((value) => !heldOption(options, value)), ...options.map(({ label }) => label)].join('\n');

/**
 * What the value of a field is kept under. That is its name, unless another field had it first: one of another type, or the same
 * one in the next copy of the form. A name can also be one that every object knows, such as "constructor". Such a field gets a
 * key of its own.
 */
function keyOf({ id, fieldName, fieldType }: PdfjsWidget, keys: Map<string, string>, apart: ReadonlyMap<string, string>): string {
  const own = `${fieldType}${apart.get(id) ?? ''}`;
  const key = (keys.get(fieldName) ?? own) === own && !(fieldName in {}) ? fieldName : `${fieldName}\0${own}`;
  keys.set(key, own);
  return key;
}

/** Whether a field shares its name with another one that had it first. The scripts of a form mean that other one. */
export const isApart = (field: string): boolean => field.includes('\0');

/** The button that was chosen where all of these are on: the one that takes all others along. It need not go along with them. */
const leading = (buttons: ButtonWidget[], on: ButtonWidget[]) => buttons.find((chosen) => on.every((button) => isOn(button, chosen)));

/**
 * Finds the radio button that is on where pdf.js does not know. It goes by a value alone, and takes
 * that from the object above the button. But buttons can exclude each other and still stand for the
 * same, or have the same name in the file, and then the value fits all of them. And one can be a field of its own below another one,
 * whose value is not about it. In both cases the drawing that the file shows for each of them tells.
 */
export async function findOn(
  { widgets, values }: { widgets: Widget[]; values: Record<string, FieldValue> }, readStates: () => Promise<(button: Widget) => boolean>,
): Promise<void> {
  const groups = new Map<string, ButtonWidget[]>();
  for (const widget of widgets) {
    if (widget.kind !== 'radio') continue;
    const group = groups.get(widget.field) ?? [];
    group.push(widget);
    groups.set(widget.field, group);
  }
  const unclear = [...groups].flatMap(([field, group]) => {
    const on = group.find(({ id }) => id === values[field]);
    // A form can also leave out the value, and only show which one is on.
    if (!on) return [group];
    const alike = group.filter(({ isHeld }) => isHeld);
    const chosen = leading([on, ...alike], alike);
    if (chosen) values[field] = chosen.id;
    return chosen ? [] : [alike];
  });
  if (unclear.length === 0) return;
  const isShownOn = await readStates();
  for (const group of unclear) {
    const shown = group.filter(isShownOn);
    const on = leading(shown, shown) ?? shown[0];
    if (on) values[on.field] = on.id;
  }
}

/** Whether a button is on when `chosen` is the one its field's value names. The screen and the file have to agree on it, so both ask here. */
export function isOn(button: ButtonWidget, chosen: ButtonWidget | undefined): boolean {
  return button.id === chosen?.id || (button.inUnison && button.onValue === chosen?.onValue);
}

/**
 * The fields that the export draws anew as soon as one of them is changed: all of them, if the file leaves that to
 * whoever opens it (NeedAppearances). pdf.js does not say so, but it shows. In such a file it does not look at the
 * drawings of the text fields, and in any other it tells what text is in them. Otherwise it is those that the file
 * does not show as they are filled in.
 */
export const drawnAnew = (written: WrittenField[]): WrittenField[] =>
  written.some(({ drawn }) => drawn === false) && !written.some(({ drawn }) => drawn) ? written : written.filter(({ isOnlyInXfa }) => isOnlyInXfa);
