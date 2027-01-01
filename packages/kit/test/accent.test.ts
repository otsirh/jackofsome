import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { accentColors } from '../src/accent.ts';
import type { ToolManifest } from '../src/tool.ts';
import { filesOf, read, ROOT } from './code.ts';

/** What there is only for a browser that cannot mix colors stands by itself. */
const PLAIN = /@supports not \(color: color-mix\([^)]*\)\) \{\s*:root \{([^}]*)\}\s*\}/;
const TOKENS = read('packages/kit/src/tokens.css').replace(PLAIN, '');
const plain = Object.fromEntries([...PLAIN.exec(read('packages/kit/src/tokens.css'))![1]!.matchAll(/(--[\w-]+): ([^;]+);/g)].map(([, name, value]) => [name!, value!]));

const tools: ToolManifest[] = await Promise.all(
  filesOf('tools/*/manifest.ts').map(async (path) => (await import(resolve(ROOT, path))).default),
);

type Scheme = 'light' | 'dark';
/** Red, green and blue as amounts of light, from 0 to 1. */
type Light = [number, number, number];

const toLight = (hex: string) => [1, 3, 5].map((start) => {
  const value = parseInt(hex.slice(start, start + 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}) as Light;

/** What `color-mix(in oklab, …)` makes of two colors, if the first has this share. */
function mix(first: Light, second: Light, share: number): Light {
  const toLab = ([r, g, b]: Light) => {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  const other = toLab(second);
  const [lightness, a, b] = toLab(first).map((value, index) => value * share + other[index]! * (1 - share)) as Light;
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const luminance = ([r, g, b]: Light) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function contrast(first: Light, second: Light): number {
  const [darker, lighter] = [luminance(first), luminance(second)].toSorted((a, b) => a - b);
  return (lighter! + 0.05) / (darker! + 0.05);
}

/** What custom properties there are, apart from those that every page has: in a browser that mixes colors, and in an older one. */
type Own = Record<string, string>;
const browsers = (accent: string): Own[] => [accentColors(accent), { ...accentColors(accent), ...plain }];

/** Parted at the commas that are in no other brackets. */
function partsOf(inside: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const letter of inside) {
    if (letter === '(') depth++;
    if (letter === ')') depth--;
    if (letter === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += letter;
  }
  return parts.map((part) => part.trim());
}

/** What a color in the styles comes out as. It knows only what is written there, and fails at anything else. */
function colorOf(written: string, scheme: Scheme, own: Own): Light {
  const text = written.trim();
  if (/^#[0-9a-f]{6}$/.test(text)) return toLight(text);
  if (text === 'white' || text === '#fff') return [1, 1, 1];
  if (text === 'black') return [0, 0, 0];
  const [, name, inside = ''] = /^([a-z-]+)\((.*)\)$/s.exec(text) ?? [];
  const parts = partsOf(inside);
  if (name === 'var') {
    const [property, otherwise] = parts as [string, string?];
    return colorOf(own[property] ?? new RegExp(`${property}: ([^;]+);`).exec(TOKENS)?.[1] ?? otherwise!, scheme, own);
  }
  if (name === 'light-dark') return colorOf(parts[scheme === 'light' ? 0 : 1]!, scheme, own);
  if (name === 'color-mix' && parts[0] === 'in oklab') {
    if ('--plain' in own) throw new Error(`An older browser has no color where ${text} is asked for`);
    const [first, second] = parts.slice(1).map((part) => /^(.*?)(?: (\d+)%)?$/.exec(part.trim())!);
    const share = first![2] ? Number(first![2]) : 100 - Number(second![2]);
    return mix(colorOf(first![1]!, scheme, own), colorOf(second![1]!, scheme, own), share / 100);
  }
  throw new Error(`This test does not know what color ${text} is`);
}

/** All values that a property has in the rules whose selector contains `selector`. */
const declared = (css: string, selector: string, property: string) => (
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors]) => selectors!.includes(selector))
    .flatMap(([, , rules]) => [...rules!.matchAll(new RegExp(`(?:^|[;\\s])${property}: ([^;]+);`, 'g'))].map(([, value]) => value!))
);

test('white can be read on the color of every tool, and that color on what a tool lies on', () => {
  for (const { id, accent } of tools) {
    expect(accent, id).toMatch(/^#[0-9a-f]{6}$/);
    for (const own of browsers(accent)) for (const scheme of ['light', 'dark'] as const) {
      const color = (text: string) => colorOf(text, scheme, own);
      expect(contrast([1, 1, 1], color('var(--accent)')), id).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color('var(--accent-text)'), color('var(--surface)')), `${id}, ${scheme}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

const pressed = "[aria-pressed='true']";
const [text] = declared(TOKENS, `.btn${pressed}`, 'color');

test('the word on a pressed button can be read on the tint of the color of every tool', () => {
  for (const { id, accent } of tools) {
    // A tool may have a tint of its own.
    const styles = [TOKENS, ...filesOf(`tools/${id}/src/**/*.css`).map(read)];
    const tints = styles.flatMap((css) => declared(css, pressed, 'background')).filter((background) => background.includes('var(--accent)'));
    for (const tint of tints) for (const own of browsers(accent)) for (const scheme of ['light', 'dark'] as const) {
      const color = (written: string) => colorOf(written, scheme, own);
      expect(contrast(color(text!), color(tint)), `${id}, ${scheme}, ${tint}`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('it can be read as well with whatever color the next tool has, and is no darker than that takes', () => {
  const [tint] = declared(TOKENS, `.btn${pressed}`, 'background');
  const steps = Array.from({ length: 18 }, (_, step) => (step * 15).toString(16).padStart(2, '0'));
  const accents = steps.flatMap((red) => steps.flatMap((green) => steps.map((blue) => `#${red}${green}${blue}`)));
  const darkened = accents.filter((accent) => contrast([1, 1, 1], toLight(accent)) >= 4.5).filter((accent) => {
    for (const own of browsers(accent)) {
      const [word, behind] = [colorOf(text!, 'light', own), colorOf(tint!, 'light', own)];
      expect(contrast(word, behind), accent).toBeGreaterThanOrEqual(4.5);
    }
    return accentColors(accent)['--accent-pressed'] !== accent;
  });
  expect(darkened.length).toBeGreaterThan(0);
  for (const accent of darkened) {
    const [word, behind] = [toLight(accent), colorOf(tint!, 'light', accentColors(accent))];
    expect(contrast(word, behind), accent).toBeLessThan(4.7);
  }
});
