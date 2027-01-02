import type { CompatData, Identifier, SimpleSupportStatement } from '@mdn/browser-compat-data';
import { read } from '../../kit/test/code.ts';
import { OLDEST } from '../src/oldBrowser.ts';
import type { Ask } from './asks.ts';

// Since when every browser has what. Mozilla keeps this data for its manual, and nobody has to give a name for it (CC0).
const { api, css, html, javascript, svg, webassembly } = JSON.parse(read('node_modules/@mdn/browser-compat-data/data.json')) as Required<CompatData>;
const builtins = javascript.builtins!;

const BROWSERS = [
  ['Chrome', 'chrome', OLDEST.chrome], ['Edge', 'edge', OLDEST.chrome], ['Firefox', 'firefox', OLDEST.firefox],
  ['Safari', 'safari', OLDEST.safari], ['Safari on iPhones', 'safari_ios', OLDEST.safari],
] as const;

/** What is asked for, in words, and the place in the data that tells of it. */
type Found = [what: string, place: Identifier];

const has = (place: Identifier | undefined): place is Identifier => place !== undefined;
const isFound = (one: [string, Identifier | undefined]): one is Found => has(one[1]);
const within = (place: Identifier) => (Object.entries(place) as [string, Identifier][]).filter(([key]) => key !== '__compat');
const dashed = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/** Names that only the compiler has for something. */
const KNOWN_AS: Record<string, string> = {
  ArrayLike: 'Array', CallableFunction: 'Function', ConcatArray: 'Array', Console: 'console', IteratorObject: 'Iterator', NewableFunction: 'Function',
  PromiseLike: 'Promise', ReadonlyArray: 'Array', ReadonlyMap: 'Map', ReadonlySet: 'Set',
};
function known(name: string): string {
  const own = name.replace(/Constructor$/, '');
  return KNOWN_AS[own] ?? own.replace(/^(Big)?(Uint|Int|Float)\d+(Clamped)?Array$/, 'TypedArray').replace(/^\w+Iterator$/, 'Iterator');
}

/** What the data has, under this, for the words that it is given. An option has names such as `options_signal_parameter` there. */
function about(what: string, place: Identifier, words: string[]): Found[] {
  return within(place).flatMap(([key, inner]) => {
    // What a browser takes for an option that is not given is another matter.
    const word = key.includes('_default_') ? undefined : words.find((one) => `_${key}_`.includes(`_${one}_`));
    return [...(word ? [[`${what}: ${word}`, inner] satisfies Found] : []), ...about(what, inner, words)];
  });
}

/** An event, by the interface that it is for. What is heard further out often belongs to another one. */
function event(type: string, owners: string[]): Found[] {
  const places = [...owners.map((owner) => api[owner]), ...Object.values(api)] as (Record<string, Identifier> | undefined)[];
  const place = places.map((one) => one?.[`${type}_event`]).find(has);
  return place ? [[`the event ${type}`, place]] : [];
}

/** A function for a value of a style, as `light-dark()`. The data has them in groups. */
const functionOf = (name: string, place: Identifier = css.types!): Identifier | undefined =>
  place[name] ?? within(place).map(([, inner]) => functionOf(name, inner)).find(has);

/** Where the data tells of what the code asks for, and of what it gives to that. Empty if it tells nothing. */
export function placesOf({ kind, of, name, words, isMade }: Ask): Found[] {
  const first = (...places: (Identifier | undefined)[]) => places.find(has);
  const owners = [...new Set(of.map(known))];
  // A window and a worker have these of their own, and nobody else knows that they are the same.
  if (/^(add|remove)EventListener$/.test(name)) return [...about(name, api.EventTarget![name]!, words), ...event(words[0] ?? '', owners), [name, api.EventTarget![name]!]];
  if ((kind === 'global' || kind === 'member') && /^on[a-z]/.test(name)) return event(name.slice(2), owners);
  switch (kind) {
    case 'global': {
      const own = first(api[name], builtins[name]);
      const place = own ?? first(api.Window![name], webassembly.api![name]);
      if (!place) return [];
      // All else that the data has under the name of an interface are its members.
      const given = name === 'fetch' ? place : isMade ? place[name] : undefined;
      return [[name, place], ...(given ? about(name, given, words) : [])];
    }
    case 'member': {
      if (owners.some((owner) => /^CSSStyle(Declaration|Properties)$/.test(owner))) {
        return [[`style.${name}`, first(css.properties![dashed(name)], api.CSSStyleDeclaration![name])] satisfies [string, Identifier | undefined]].filter(isFound);
      }
      const found = owners.flatMap((owner) => {
        const isGlobal = owner === 'Window' || owner === 'globalThis';
        const holders = [api[owner], builtins[owner], builtins.Intl![owner], webassembly.api![owner], ...(isGlobal ? [api.Window, api] : [])];
        return holders.flatMap((holder) => [holder?.[name], holder?.[`${name}_static`]]).filter(has).map((place): Found => [isGlobal ? name : `${owner}.${name}`, place]);
      })[0];
      return found ? [found, ...about(...found, words)] : [];
    }
    case 'element':
      return [[`<${name}>`, first(html.elements![name], svg.elements![name])] satisfies [string, Identifier | undefined]].filter(isFound);
    case 'attribute': {
      const [tag] = of as [string];
      const interfaces = [`HTML${tag[0]!.toUpperCase()}${tag.slice(1)}Element`, 'Element', 'HTMLElement'];
      if (/^on[A-Z]/.test(name)) return event({ onDoubleClick: 'dblclick' }[name] ?? name.slice(2).replace(/Capture$/, '').toLowerCase(), interfaces);
      const own = { className: 'class', htmlFor: 'for' }[name] ?? name;
      const element = first(html.elements![tag], svg.elements![tag]);
      const place = first(...[own.toLowerCase(), own, dashed(own)].flatMap((one) => [element?.[one], html.global_attributes![one], svg.global_attributes![one]]));
      return [
        ...(place ? [[`<${tag} ${name}>`, place] satisfies Found, ...about(`<${tag} ${name}>`, place, words)] : []),
        ...words.map((word): [string, Identifier | undefined] => [`<${tag} ${name}="${word}">`, element?.[`${own}_${word}`]]).filter(isFound),
      ];
    }
    case 'selector':
      return [[`:${name}${name.endsWith('(') ? ')' : ''}`, css.selectors![name.replace('(', '')]] satisfies [string, Identifier | undefined]].filter(isFound);
    case 'rule': {
      const place = css['at-rules']![name];
      return place ? [[`@${name}`, place], ...about(`@${name}`, place, words)] : [];
    }
    case 'style': {
      const property = css.properties![name];
      const values = words.map((word): [string, Identifier | undefined] => (word.endsWith('(') ? [`${word})`, functionOf(word.slice(0, -1))] : [`${name}: ${word}`, property?.[word]]));
      return ([[name, property], ...values] satisfies [string, Identifier | undefined][]).filter(isFound);
    }
  }
}

/** Which of the oldest browsers lack this, or a part of it, each in words that go on after "which". */
export function lackOf(place: Identifier): string[] {
  const { support } = place.__compat ?? {};
  if (!support) return [];
  const version = (text: string) => (text === 'preview' ? Infinity : parseFloat(text.replace('≤', '')));
  return BROWSERS.flatMap(([browser, id, oldest]) => {
    // Under another name, or only for those who turn it on, it is not there for the code.
    const own = ([support[id] ?? []].flat() as SimpleSupportStatement[]).filter((one) => !one.flags && !one.prefix && !one.alternative_name);
    const since = ({ version_added: added }: SimpleSupportStatement) => (added ? version(added) : Infinity);
    const isThere = (one: SimpleSupportStatement) => since(one) <= oldest && !(one.version_removed && version(one.version_removed) <= oldest);
    const whole = own.filter((one) => !one.partial_implementation);
    if (whole.some(isThere)) return [];
    const next = Math.min(...whole.map(since).filter((one) => one > oldest));
    return [`${browser} ${own.some(isThere) ? 'has only in part' : 'does not have'}${Number.isFinite(next) ? ` before version ${next}` : ''}`];
  });
}
