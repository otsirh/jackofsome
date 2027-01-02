import type { Answer, Question, ScriptValue } from '../engine/form-scripts.ts';
import type { OpenedPdf } from '../engine/open.ts';
import { numberIn } from '../engine/numbers.ts';
import { isApart, isOn, optionFor } from '../engine/read.ts';
import type { ButtonWidget, FieldValue, FieldValues, Widget } from '../engine/types.ts';
import { isSame, type Told, type Work } from './entry.ts';

/** All the places of a form, also those that only its scripts can fill in, and what the file has in the fields. */
export interface Form {
  places: Widget[];
  byId: ReadonlyMap<string, Widget>;
  byField: ReadonlyMap<string, Widget[]>;
  values: FieldValues;
}

export function formOf({ widgets, aside, values }: Pick<OpenedPdf, 'widgets' | 'aside' | 'values'>): Form {
  const places = [...widgets, ...aside];
  const byField = new Map<string, Widget[]>();
  for (const widget of places) {
    const others = byField.get(widget.field);
    if (others) others.push(widget);
    else byField.set(widget.field, [widget]);
  }
  return { places, byId: new Map(places.map((widget) => [widget.id, widget])), byField, values };
}

const isButton = (widget: Widget | undefined): widget is ButtonWidget => widget?.kind === 'checkbox' || widget?.kind === 'radio';
const buttonOf = ({ byId }: Form, id: FieldValue): ButtonWidget | undefined => {
  const widget = byId.get(id as string);
  return isButton(widget) ? widget : undefined;
};

/** A value of ours the way the scripts of the form know it. */
function forScripts(form: Form, widget: Widget, value: FieldValue): ScriptValue {
  if (isButton(widget)) return buttonOf(form, value)?.onValue ?? (widget.kind === 'checkbox' ? 'Off' : '');
  if (widget.kind === 'choice') return widget.multiple ? value : value[0] ?? '';
  return (widget.kind === 'text' && optionFor(widget, value as string)?.value) || value;
}

/** What they have put into a field that has held `before`, as a value of ours. */
function fromScripts(form: Form, places: Widget[], value: ScriptValue, before: FieldValue): FieldValue {
  const [widget] = places;
  if (isButton(widget)) {
    // Several can stand for the same, and then it can be any of them.
    if (buttonOf(form, before)?.onValue === value) return before;
    return places.find((place) => isButton(place) && place.onValue === value)?.id ?? '';
  }
  if (widget?.kind === 'choice') return [value].flat().filter(Boolean);
  const text = [value].flat().join(', ');
  return (widget?.kind === 'text' && widget.options?.find((option) => option.value === text)?.label) || text;
}

/** Whether two values are the same. A form can write down the same number in another way. */
const isSameValue = (one: FieldValue, other: FieldValue) =>
  isSame(one, other) || (typeof one === 'string' && typeof other === 'string' && numberIn(one) === numberIn(other));
/** Without what a form can add to a text, and it still says the same: `359 888` and `359-888`, but not `5` and `-5`. */
const bare = (text: string) => text.trim().toLowerCase().replace(/(?!^-)[^\p{L}\p{N}]/gu, '');
/** Whether two texts say the same to whoever reads them. */
const isAlike = (one: string, other: string) => isSameValue(one, other) || bare(one) === bare(other);

const valueIn = ({ values }: Form, { changes }: Work, field: string): FieldValue => changes[field] ?? values[field] ?? '';

/** What the form has to be asked about a step that nobody has asked it about yet. */
export function questionOf(form: Form, work: Work): Question {
  const { changes, told = {}, due = [] } = work;
  const isKnown = (field: string) => !isApart(field) && form.byField.has(field);
  const values = Object.entries(changes).filter(([field]) => isKnown(field)).map(([field, value]): [string, ScriptValue] => {
    const said = told[field];
    return [field, said?.isRefused && said.value === value ? '' : forScripts(form, form.byField.get(field)![0]!, value)];
  });
  const deeds = due.map((id) => form.byId.get(id)!).filter(({ field }) => isKnown(field)).map((widget) => {
    const value = valueIn(form, work, widget.field);
    return { id: widget.id, value: isButton(widget) ? isOn(widget, buttonOf(form, value)) : forScripts(form, widget, value) };
  });
  return { values: new Map(values), deeds };
}

/**
 * Some work once the form has answered what comes of a step, which had led to `asked`. This can be that same state, or one that
 * came after it. What the person has entered since then stays.
 */
export function withAnswer(form: Form, work: Work, asked: Work, { said, refused, failed }: Answer): Work {
  const changes: Record<string, FieldValue> = { ...work.changes };
  const told: Record<string, Told> = { ...work.told };
  const entered = new Set((asked.due ?? []).map((id) => form.byId.get(id)!.field));
  let isChanged = false;
  const isUntouched = (field: string) => work.changes[field] === asked.changes[field];
  for (const [field, { value, look }] of said) {
    const places = form.byField.get(field);
    if (!places || !isUntouched(field)) continue;
    const before = valueIn(form, asked, field);
    const given = fromScripts(form, places, value, before);
    // A number that was typed is already the way the form takes it.
    const now = (entered.has(field) ? isSame : isSameValue)(given, before) ? before : given;
    // A file can hold the right total and show an old one, also in only one of the places where it stands. Then it is drawn anew,
    // but not before somebody has filled in anything.
    const isOld = entered.size > 0 && work.changes[field] === undefined && places.some((place) =>
      place.kind === 'text' && place.look !== undefined && !isAlike(place.look, look ?? String(now)));
    if (now !== before || isOld) {
      changes[field] = now;
      isChanged = true;
    }
    const last = asked.told?.[field];
    const own = entered.has(field) ? before : last && isSame(last.value, before) ? last.entered : undefined;
    told[field] = { value: now, ...(look !== undefined && { look }), ...(own !== undefined && { entered: own }) };
  }
  for (const field of refused) {
    const value = valueIn(form, asked, field);
    if (isUntouched(field)) told[field] = { value, entered: value, isRefused: true };
  }
  return { ...work, changes: isChanged ? changes : work.changes, told, failed, due: work.due === asked.due ? undefined : work.due };
}

/** What the form has said of the value that a field has now. */
function toldOf(form: Form, work: Work, field: string): Told | undefined {
  const said = work.told?.[field];
  return said && isSame(said.value, valueIn(form, work, field)) ? said : undefined;
}

/** What stands in a place as long as nobody is writing there, if that is not what the field holds. */
export function lookOf(form: Form, work: Work, widget: Widget): string | undefined {
  if (widget.kind !== 'text') return undefined;
  // The file keeps the drawing of a field that stays as it is.
  const look = (work.changes[widget.field] === undefined ? widget.look : undefined) ?? toldOf(form, work, widget.field)?.look;
  return look !== undefined && widget.comb && look.length > widget.maxLength ? undefined : look;
}

/** The same for the file, by field. */
export const looksOf = (form: Form, work: Work): Record<string, string> =>
  Object.fromEntries(Object.keys(work.told ?? {}).flatMap((field) => {
    const look = lookOf(form, work, form.byField.get(field)![0]!);
    return look === undefined ? [] : [[field, look]];
  }));

/** The fields in which the form does not take what the person has written, and those in which it has put something else. */
export function toTell(form: Form, work: Work): { refused: Widget[]; altered: Widget[] } {
  const [refused, altered]: [Widget[], Widget[]] = [[], []];
  for (const field of Object.keys(work.told ?? {})) {
    const [widget] = form.byField.get(field)!;
    const { value, entered, isRefused } = toldOf(form, work, field) ?? {};
    if (isRefused) refused.push(widget!);
    // A total that somebody writes over is the form's to work out again.
    if (widget!.kind !== 'text' || widget!.isTotal || typeof entered !== 'string' || typeof value !== 'string') continue;
    if (!isAlike(entered, value)) altered.push(widget!);
  }
  return { refused, altered };
}

/** The totals that are shown otherwise than before, each with its name. They stand elsewhere than the person is, so only the eyes would tell. */
export function newTotals(form: Form, before: Work, after: Work): string[] {
  const shown = (work: Work, widget: Widget) => lookOf(form, work, widget) ?? valueIn(form, work, widget.field);
  const totals = form.places.filter((widget) =>
    widget.kind === 'text' && widget.isTotal && !widget.isHidden && shown(before, widget) !== shown(after, widget));
  // One can stand in several places.
  return [...new Set(totals.map((widget) => `${widget.label}: ${shown(after, widget) as string}`))];
}

/** The first of them in a row. Nobody takes in more at once. */
export const few = (some: string[]): string => (some.length > 5 ? `${some.slice(0, 5).join(', ')}…` : some.join(', '));
/** The same for a sentence that says something else of one than of several. */
export const counted = (some: string[]): [some: string, count: number] => [few(some), some.length];
