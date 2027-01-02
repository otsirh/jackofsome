/** A part of what is filled in as XFA: a value, a group of them, or a text. Only a text has no name, and no parts. */
export interface Part {
  name: string;
  parts: Part[];
  text: string;
}

/*
 * A form can be written down twice: in its fields, and once more as XFA. What is filled in should stand in both, and programs of
 * offices that fill in forms for people write it only as XFA at times. What is here finds it for a field. All of it is used in two
 * places that have to agree: in the worker, for what is shown, and where a file is written. It goes into the worker as text, so
 * no function here can use anything from outside of it.
 */

/**
 * Reads what is filled in as XFA. A form has that in one piece, or in several that are called by what is in them. They are XML,
 * and if that is damaged, it is read as far as it goes.
 */
export function valuesAmong(pieces: [called: string, bytes: Uint8Array][]): Part | undefined {
  /** Groups are in others, and those in others again. Nothing real goes as deep as this. */
  const DEEPEST = 100;
  const SIGNS: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  /** The text that is meant. Some signs are written by their names or their numbers. */
  const plain = (written: string) => written.replace(/&(?:#x([\da-fA-F]{1,6})|#(\d{1,7})|(lt|gt|amp|quot|apos));/g, (all, hex?: string, decimal?: string, sign?: string) => {
    if (sign) return SIGNS[sign]!;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

  const own = pieces.find(([called, bytes]) => called === 'datasets' && bytes.length > 0);
  let xml: string;
  try {
    xml = (own ? [own] : pieces).map(([, bytes]) => new TextDecoder('utf-8', { fatal: true }).decode(bytes)).join('');
  } catch {
    return undefined;
  }
  const open: Part[] = [{ name: '', parts: [], text: '' }];
  let at = 0;
  /** All from here up to this, and goes on behind it. */
  const upTo = (end: string): string => {
    const [from, found] = [at, xml.indexOf(end, at)];
    at = found < 0 ? xml.length : found + end.length;
    return xml.slice(from, found < 0 ? undefined : found);
  };
  /** The same for the sign that ends what is said of a part. There it can stand in quotation marks as well. */
  const upToEnd = (): string => {
    const from = at;
    for (; at < xml.length && xml[at] !== '>'; at++) {
      if (xml[at] !== '"' && xml[at] !== "'") continue;
      at = xml.indexOf(xml[at]!, at + 1);
      if (at < 0) at = xml.length;
    }
    return xml.slice(from, at++);
  };
  const write = (text: string) => void (text && open.at(-1)!.parts.push({ name: '', parts: [], text }));
  while (at < xml.length) {
    write(plain(upTo('<')));
    if (xml.startsWith('!--', at)) upTo('-->');
    else if (xml.startsWith('![CDATA[', at)) write(upTo(']]>').slice(8));
    else if (xml.startsWith('?', at)) upTo('?>');
    else if (xml.startsWith('!', at)) upTo('>');
    else if (xml.startsWith('/', at)) {
      upTo('>');
      if (open.length > 1) open.pop();
    } else if (at < xml.length) {
      const tag = upToEnd();
      const part: Part = { name: /^[^\s/]*/.exec(tag)![0], parts: [], text: '' };
      open.at(-1)!.parts.push(part);
      if (!tag.endsWith('/')) open.push(part);
      if (open.length > DEEPEST) return undefined;
    }
  }
  const [all] = open[0]!.parts.filter(({ name }) => name);
  return all && [all, ...all.parts].find(({ name }) => /(?:^|:)datasets$/.test(name));
}

/**
 * What is filled in for a field, by its whole name, such as `form[0].#subform[1].Employer[0].Name[0]`. It is `undefined` if there
 * is nothing for it, or if nobody can tell which of several values is meant.
 *
 * The values are in groups that are called like those of the form. A group of the form that has no name, but a #, has none of its
 * own there, and neither have some with a name. What is in those stands in the group above.
 */
export function filledIn(values: Part, field: string): string | string[] | undefined {
  const named = ({ parts }: Part) => parts.filter(({ name }) => name);
  const textOf = ({ name, parts, text }: Part): string => (/(?:^|:)br$/.test(name) ? '\n' : text + parts.map(textOf).join(''));
  const names = field.split('.').filter((name) => !name.startsWith('#')).map((written) => {
    const [, name, place] = /^(.*?)(?:\[(\d{1,9})\])?$/s.exec(written)!;
    return { name, place: Number(place ?? 0) };
  });
  const last = names.pop();
  let group = named(values).find(({ name }) => /(?:^|:)data$/.test(name));
  if (!last?.name || !group) return undefined;
  let isCertain = true;
  for (const { name, place } of names) {
    const next: Part | undefined = named(group).filter((part) => part.name === name)[place];
    if (next) group = next;
    else isCertain = false;
  }
  const called = named(group).filter(({ name }) => name === last.name);
  // If there is only one, all fields of this name show it, as with the number of a case at the top of each page.
  const found = called.length === 1 ? called[0] : isCertain ? called[last.place] : undefined;
  if (!found) return undefined;
  const parts = named(found);
  if (parts.length === 0) return /\S/.test(textOf(found)) ? textOf(found) : '';
  // From a list several things can be chosen.
  if (parts.every(({ name }) => name === 'value')) return parts.map(textOf);
  // Text in which single words can look otherwise, written like a page of the web. Each part of it is a line of its own.
  if (/(?:^|:)body$/.test(parts[0]!.name)) {
    const lines = named(parts[0]!).some(({ name }) => /(?:^|:)p$/.test(name)) ? named(parts[0]!) : [parts[0]!];
    const spaced = (one: Part): Part => ({ ...one, parts: one.parts.map(spaced), text: one.text.replace(/[ \t\r\n]+/g, ' ') });
    return lines.map((line) => textOf(spaced(line)).replace(/^ | $/g, '')).join('\n');
  }
  // What holds anything else is a group and no value.
  return undefined;
}

interface Dict {
  get: (name: string) => unknown;
}
interface Stream {
  reset: () => void;
  getBytes: () => Uint8Array;
}
/** A file as pdf.js has it. */
interface File {
  root?: Dict;
  fetchIfRef: (ref: unknown) => unknown;
}
/** What makes the fields out of their dictionaries in the worker of pdf.js. */
interface FieldMaker {
  _create: (xref: File, ref: unknown, globals: { xfaDatasets: { getValue: (path: string) => string | string[] } | null }, ...more: unknown[]) => Field | undefined;
}
interface Field {
  data: { hasAppearance: boolean; fieldValue: unknown; exportValue?: string; buttonValue?: string; isOnlyInXfa?: boolean };
  /** The last part of its name. For a place where a field is shown this is mostly nothing, for only the field has a name. */
  setTitle: (title: unknown) => void;
  /** The whole one. */
  _constructFieldName: (dict: Dict) => string;
  _hasValueFromXFA: boolean;
  /** How it is drawn. A box has a drawing for when it is ticked, and that state has a name. */
  appearance: unknown;
  checkedAppearance?: unknown;
  _onStateName?: string | null;
}

/**
 * Has pdf.js find what is filled in as XFA by the whole name of a field. It looks only at the last part of that, and takes the
 * first value that is called so. So in a form that Adobe Reader had filled in, an empty field showed what stands in another
 * one: the name of the employer in the place for a new name. For a field in several places it does not look at all. And what is
 * not there for a field was nothing to pdf.js, even if the form says what the field has to begin with.
 *
 * The field itself is often drawn all the same, as it was when it was empty. pdf.js went by that drawing. Now the value is drawn
 * instead, see `tellValues`, and a box is ticked.
 *
 * This runs in the worker, after pdf.js.
 */
export function findFilledIn(maker: FieldMaker, { prototype }: { prototype: Field }, among: typeof valuesAmong, find: typeof filledIn): void {
  const { _create } = maker;
  const { setTitle } = prototype;
  // It does nothing else with this, and asks for a value only if there is something.
  prototype.setTitle = function (title) {
    setTitle.call(this, title ?? '-');
  };
  const isStream = (object: unknown): object is Stream => typeof (object as Partial<Stream> | undefined)?.getBytes === 'function';
  const bytesOf = (piece: Stream) => {
    piece.reset();
    const bytes = piece.getBytes();
    piece.reset();
    return bytes;
  };
  const known = new WeakMap<File, { values?: Part } | null>();
  /** Null for a form that is written down only once. */
  const valuesOf = (file: File) => {
    try {
      const form = file.root?.get('AcroForm') as Partial<Dict> | undefined;
      const xfa = form?.get?.('XFA');
      if (!xfa) return null;
      const list = Array.isArray(xfa) ? xfa.map((one) => file.fetchIfRef(one)) : ['', xfa];
      return { values: among(list.flatMap((piece, index): [string, Uint8Array][] => (index % 2 === 1 && isStream(piece) ? [[String(list[index - 1]), bytesOf(piece)]] : []))) };
    } catch {
      return {};
    }
  };
  maker._create = function (file, ref, globals, ...more) {
    if (!known.has(file)) known.set(file, valuesOf(file));
    const form = known.get(file);
    const dict = form && (file.fetchIfRef(ref) as Dict | undefined);
    if (!dict?.get || (dict.get('Subtype') as { name?: string } | undefined)?.name !== 'Widget') return _create.call(this, file, ref, globals, ...more);
    const value = form?.values && find(form.values, prototype._constructFieldName(dict));
    const field = _create.call(this, file, ref, { ...globals, xfaDatasets: value === undefined ? null : { getValue: () => value } }, ...more);
    if (!field?._hasValueFromXFA || !/\S/.test(String(value))) return field;
    const { data } = field;
    data.isOnlyInXfa = true;
    // Of a list pdf.js may know by other means what is chosen.
    if (Array.isArray(data.fieldValue)) data.fieldValue = [value].flat();
    if (field.checkedAppearance === undefined) data.hasAppearance = false;
    else if (field.checkedAppearance && field._onStateName === value) {
      field.appearance = field.checkedAppearance;
      data.hasAppearance = true;
      data.fieldValue = data.exportValue ?? data.buttonValue;
    }
    return field;
  };
}
