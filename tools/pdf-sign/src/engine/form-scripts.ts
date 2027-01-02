// @ts-expect-error pdf.js does not say what is in this part of it.
import { QuickJSSandbox } from 'pdfjs-dist/legacy/build/pdf.sandbox.min.mjs';
import { numberIn, otherReadings } from './numbers.ts';

/*
 * A form can have scripts. They work out its totals, write a number the way it should look, and refuse what is no date. They
 * come from strangers, so they run in an engine of their own, which pdf.js has for Firefox and which sees nothing of what is
 * around it. All that they can do is to ask for something, and here nothing is done for them but what they put into fields:
 * no message is shown, no address is opened, nothing is printed or sent, and what they put off for later is forgotten.
 *
 * This runs in a worker, so that a script that never ends can be ended with it. pdf.js does some things in a way that would
 * surprise whoever fills in the form. Here it is as in Acrobat:
 * - what a script puts into another field counts in the totals, and is written the way that this field has for it;
 * - a box is ticked before the scripts run that a click on it starts;
 * - a date is a text that somebody types, and no moment;
 * - a total that somebody writes over stays so until another field is filled in;
 * - a field stays empty where there is nothing in it, without a sign for percent.
 * Acrobat itself shows "NaN" where a script has counted with what is no number. Here there is nothing then. And whatever form a
 * field takes, a number that somebody has typed stays as it was typed.
 */

/** A value as the scripts know it. Of a box or a round button it is what that stands for. */
export type ScriptValue = string | string[];

/** What pdf.js tells of one of the places of a field, or of what is above them. */
export interface ScriptField {
  id: string;
  /** Empty for what is above the places. */
  type: string;
  value?: ScriptValue | null;
  password?: boolean;
  items?: { exportValue: string | null }[];
  actions?: Map<string, string[]> | null;
  /** pdf.js would have the browser ask for the date. */
  hasDatetimeHTML?: boolean;
}

export interface ScriptedForm {
  /** By name. */
  fields: Map<string, ScriptField[]>;
  /** The totals in the order in which they are worked out, by the id of a place or of what is above it. */
  order: string[];
  /** Those of the document: functions that the fields call, and what runs when it is opened. */
  scripts: Map<string, string[]>;
  fileName: string;
  pageCount: number;
  lang: string;
}

/** What somebody has done in one of the places: the text, what is chosen, or whether it is on now. */
export interface Deed {
  id: string;
  value: ScriptValue | boolean;
}

export interface Question {
  /** What the fields hold, by name. Those that are not in here hold what they have in the file. */
  values: Map<string, ScriptValue>;
  deeds: Deed[];
}

export interface Answer {
  /** What the fields hold of which the form has said something, by name, and how it is written if it looks different. */
  said: Map<string, { value: ScriptValue; look?: string }>;
  /** The fields that do not take what was entered. For the form they are empty. */
  refused: string[];
  /** The totals that their own script could not work out. */
  failed: string[];
}

/** One of the things that the scripts ask for. */
interface Message {
  id?: string;
  command?: string;
  value?: unknown;
  formattedValue?: string | null;
  indices?: number | number[];
  selRange?: unknown;
}

/** The engine would take two gigabytes, and a phone would end the whole page for it. */
const MOST_MEMORY = 256 * 1024 * 1024;
const MEMORY_PAGE = 64 * 1024;
/** A page is full with a few thousand letters. What a script writes has to be laid out by the page, which would stand still for a hundred million. */
const MOST_LETTERS = 100_000;

/** An event of the document with this name brings in what the page has to tell. */
const TAKE = 'jackofsome';
/** Puts values into fields as if they had always been there. A list that takes other texts too is given those first. */
const TAKE_IN = `if (event.value) (function (told) {
  globalThis.jackofsomeKept = told.kept;
  told.values.forEach(function (one) {
    var field = getField(one.name);
    if (!field) return;
    if (one.isOther) field.insertItemAt(one.value, one.value, -1);
    field.value = one.value;
  });
  if (told.isToCalculate) calculateNow();
})(JSON.parse(event.value));`;
/** Comes after the script of a total: what somebody has just written there stays. */
const KEEP = 'if (globalThis.jackofsomeKept && jackofsomeKept.includes(event.target.name)) event.value = null;';
/** Comes after the script that writes a value its way. Of what a script has put in, pdf.js does not ask for that. */
const ASKED = -1;
const LOOK = `${TAKE}:`;
const TELL_LOOK = `if (event.commitKey === ${ASKED}) console.println("${LOOK}" + event.value);`;

const isButton = ({ type }: ScriptField) => type === 'checkbox' || type === 'radiobutton';
const isList = ({ type }: ScriptField) => type === 'combobox' || type === 'listbox';
/** Some lists take other texts than they have. */
const isOther = (field: ScriptField, value: ScriptValue) =>
  isList(field) && typeof value === 'string' && value !== '' && !field.items?.some(({ exportValue }) => exportValue === value);
const isSame = (one: ScriptValue, other: ScriptValue) => JSON.stringify(one) === JSON.stringify(other);

/** What a script has left in a field can be anything. Where it has counted with what is no number, there is nothing to show. */
function textOf(value: unknown): string {
  const text = String(value ?? '');
  return text === 'NaN' ? '' : text;
}

/** Starts the engine, whose files are in the folder `programs`, and opens the form in it. */
export async function runForm(form: ScriptedForm, programs: string): Promise<{ opened: Answer; ask: (question: Question) => Answer }> {
  /** The first place of each field. */
  const fields = new Map([...form.fields].flatMap(([name, places]) => {
    const place = places.find(({ type }) => type !== '');
    return place ? [[name, place] as const] : [];
  }));
  const names = new Map([...form.fields].flatMap(([name, places]) => places.map(({ id }) => [id, name] as const)));
  const fieldOf = (id: string): [name: string, field: ScriptField] | undefined => {
    const name = names.get(id);
    const field = name === undefined ? undefined : fields.get(name);
    return field && !field.password ? [name!, field] : undefined;
  };
  const inFile = new Map([...fields].map(([name, { type, value, password }]): [string, ScriptValue] =>
    [name, password || (type === 'radiobutton' && value === 'Off') ? '' : value ?? '']));
  /** What the engine has in the fields. */
  const known = new Map(inFile);

  /** What it has said since it was asked. `isBare` is what a script has put into another field. */
  let said = new Map<string, { value: ScriptValue; look?: string; isBare: boolean; isRefusal: boolean }>();
  let failed = new Set<string>();
  let printed: string | undefined;
  let isTooLong = false;
  const hear = ({ id = '', command, value, formattedValue, indices, selRange }: Message) => {
    // pdf.js says in front of it where it comes from. What else a script prints is for nobody.
    if (command === 'println' && textOf(value).includes(LOOK)) printed = textOf(value).split(LOOK).slice(1).join(LOOK);
    const failure = command === 'error' ? /^Error when executing "Calculate" for field "(.+?)"/.exec(textOf(value)) : null;
    if (failure && names.has(failure[1]!)) failed.add(names.get(failure[1]!)!);
    const [name, field] = fieldOf(id) ?? [];
    if (name === undefined || (value === undefined && indices === undefined)) return;
    const now = indices !== undefined ? [indices].flat().map((index) => textOf(field!.items?.[index]?.exportValue))
      : Array.isArray(value) ? value.map(textOf) : textOf(value);
    // To throw here would leave the engine in the middle of something.
    isTooLong ||= [now.length, formattedValue?.length ?? 0, ...(Array.isArray(now) ? now.map(({ length }) => length) : [])].some((length) => length > MOST_LETTERS);
    known.set(name, now);
    said.set(name, {
      value: now, isBare: formattedValue === undefined, isRefusal: selRange !== undefined,
      // An empty field can come with half of a look, such as the sign for percent.
      ...(typeof formattedValue === 'string' && now !== '' && { look: formattedValue }),
    });
  };
  const sandbox = await startEngine(programs, hear);

  /** Whatever makes it work out the totals starts with none of them failed. */
  const calculate = (event: object) => {
    failed = new Set();
    sandbox.dispatchEvent(event);
  };
  const take = (values: [name: string, value: ScriptValue][], kept: string[], isToCalculate: boolean) => {
    const told = values.map(([name, value]) => {
      const field = fields.get(name)!;
      // For pdf.js any text that a round button does not stand for can switch on another one.
      return { name, value: field.type === 'radiobutton' ? value || null : value, isOther: isOther(field, value) };
    });
    calculate({ id: 'doc', name: TAKE, value: JSON.stringify({ values: told, kept, isToCalculate }) });
    for (const [name, value] of values) {
      known.set(name, value);
      // It has only repeated what it was told.
      if (!isToCalculate || said.get(name)?.isBare) said.delete(name);
    }
  };

  /** How a field writes this. */
  const lookOf = (name: string, value: ScriptValue): string | undefined => {
    const { id, actions } = fields.get(name)!;
    if (!actions?.has('Format') || value.length === 0) return undefined;
    printed = undefined;
    sandbox.dispatchEvent({ id, name: 'Format', value, commitKey: ASKED });
    isTooLong ||= (printed ?? '').length > MOST_LETTERS;
    return printed;
  };
  /** What a script has put into another field counts in the totals, and is written the way of that field. */
  const finish = (refused: string[], kept: string[] = []): Answer => {
    const bare = () => [...said].filter(([, { isBare }]) => isBare);
    if (bare().length > 0) take([], kept, true);
    for (const [name, one] of bare()) {
      const look = lookOf(name, one.value);
      if (look !== undefined) said.set(name, { ...one, look });
    }
    if (isTooLong) throw new RangeError('The scripts of this form write too much');
    return {
      said: new Map([...said].map(([name, { value, look }]) => [name, { value, ...(look !== undefined && look !== value && { look }) }])),
      refused, failed: [...failed],
    };
  };

  /** Enters something into a field, and tells whether the form takes it. */
  const enter = (id: string, name: string, readings: ScriptValue[]): boolean => {
    for (const reading of readings) {
      said.delete(name);
      calculate({ id, name: 'Keystroke', value: reading, change: '', willCommit: true, commitKey: 1, selStart: reading.length, selEnd: reading.length });
      const one = said.get(name);
      // A script can also empty the field and say why in a message, which nobody would see here.
      if (reading.length === 0 || (one && !one.isRefusal && one.value.length > 0)) {
        // For the engine `1234,5` is `1234.5` from now on. What somebody has typed is not to change for that.
        if (one && typeof one.value === 'string' && typeof reading === 'string' && numberIn(one.value) === numberIn(reading)) {
          said.set(name, { ...one, value: reading });
          known.set(name, reading);
        }
        return true;
      }
    }
    take([[name, '']], [], true);
    said.delete(name);
    return false;
  };

  /** Runs the scripts for something that somebody has done, and tells the field if it does not take that. */
  const act = ({ id, value }: Deed, kept: string[]): string[] => {
    const [name, field] = fieldOf(id) ?? [];
    if (name === undefined || field === undefined) return [];
    let isTaken = true;
    if (isButton(field)) {
      const before = ['Mouse Down', 'Mouse Up', ...(field.actions?.has('Validate') ? ['Validate'] : [])];
      for (const event of before) sandbox.dispatchEvent({ id, name: event, value });
      // For pdf.js a click on a round button always switches it on.
      if (value || field.type === 'checkbox') calculate({ id, name: 'Action', value });
      else take([], kept, true);
    } else if (isList(field)) {
      // pdf.js takes only what is in the list by then.
      if (isOther(field, value as ScriptValue)) take([[name, value as ScriptValue]], [], false);
      sandbox.dispatchEvent({ id, name: 'Keystroke', value, change: [value].flat().join(), changeEx: value, willCommit: false, commitKey: 1 });
      isTaken = enter(id, name, [value as ScriptValue]);
    } else {
      isTaken = enter(id, name, [value as string, ...(isForNumbers(field) ? otherReadings(value as string) : [])]);
    }
    sandbox.dispatchEvent({ id, name: 'Blur', value });
    return isTaken ? [] : [name];
  };

  sandbox.create({
    objects: new Map([...form.fields].map(([name, places]) => [name, places.map(readied)])),
    calculationOrder: form.order,
    appInfo: { platform: '', language: form.lang },
    docInfo: { actions: new Map([...form.scripts, [TAKE, [TAKE_IN]]]), filename: form.fileName, numPages: form.pageCount, URL: '' },
  });
  sandbox.dispatchEvent({ id: 'doc', name: 'Open' });
  const opened = finish([]);
  // Of some fields the file has the value, and leaves it to the reader to draw it.
  for (const [name, value] of inFile) {
    const look = opened.said.has(name) ? undefined : lookOf(name, value);
    if (look !== undefined && look !== value) opened.said.set(name, { value, look });
  }
  return {
    opened,
    ask({ values, deeds }) {
      const acted = new Map(deeds.flatMap(({ id }) => {
        const found = fieldOf(id);
        return found ? [found] : [];
      }));
      const kept = [...acted.keys()];
      // What is typed or chosen comes in by itself. Until then the field has what was there before, and a script can compare.
      const news = [...inFile].map(([name, first]): [string, ScriptValue] => [name, values.get(name) ?? first]).filter(([name, value]) =>
        !isSame(value, known.get(name)!) && (!acted.has(name) || isButton(acted.get(name)!)));
      said = new Map();
      take(news, kept, false);
      return finish(deeds.flatMap((deed) => act(deed, kept)), kept);
    },
  };
}

/** What pdf.js takes for the window of the page is all that the engine can reach. */
async function startEngine(programs: string, hear: (message: Message) => void) {
  const { grow } = WebAssembly.Memory.prototype;
  WebAssembly.Memory.prototype.grow = function (this: WebAssembly.Memory, pages: number) {
    if (this.buffer.byteLength + pages * MEMORY_PAGE > MOST_MEMORY) throw new RangeError('The scripts of this form take too much memory');
    return grow.call(this, pages);
  };
  const nothing = () => {};
  Object.assign(globalThis, {
    window: {
      CustomEvent: class {
        detail: Message;
        constructor(_: string, { detail }: { detail: Message }) {
          this.detail = detail;
        }
      },
      dispatchEvent: ({ detail }: { detail: Message }) => hear(detail),
      alert: nothing, confirm: () => false, prompt: () => null,
      setTimeout: nothing, clearTimeout: nothing, setInterval: nothing, clearInterval: nothing,
      console: { log: nothing, warn: nothing, error: nothing },
      URL,
    },
  });
  return QuickJSSandbox(programs) as Promise<{ create: (form: object) => void; dispatchEvent: (event: object) => void }>;
}

/** A place of a field with what has to be added to its scripts. */
function readied(place: ScriptField): ScriptField & { datetimeFormat: null } {
  const actions = new Map(place.actions);
  const [formats, calculations] = [actions.get('Format'), actions.get('Calculate')];
  if (formats) {
    // pdf.js has put what looks at a typed date beside what writes it, for a date that only the browser asks for.
    const isForTyping = (script: string) => place.hasDatetimeHTML === true && script.includes('_Keystroke');
    if (formats.some(isForTyping)) actions.set('Keystroke', formats.filter(isForTyping));
    actions.set('Format', [...formats.filter((script) => !isForTyping(script)), TELL_LOOK]);
  }
  if (calculations) actions.set('Calculate', [...calculations, KEEP]);
  return { ...place, actions, hasDatetimeHTML: false, datetimeFormat: null, ...(place.password && { value: '' }) };
}

const isForNumbers = ({ actions }: ScriptField): boolean =>
  /AF(Number|Percent)_/.test([...actions?.get('Keystroke') ?? [], ...actions?.get('Format') ?? []].join());
