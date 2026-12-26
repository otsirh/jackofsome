import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { FontId } from '../src/engine/scripts.ts';

const require = createRequire(import.meta.url);
/** By the name that the file has in the address. */
const FILES: Record<string, [id: FontId, folder: string]> = {
  'Arimo_400Regular.ttf': ['base', 'arimo'],
  'NotoSansArabic_400Regular.ttf': ['arabic', 'noto-sans-arabic'],
  'NotoSansDevanagari_400Regular.ttf': ['devanagari', 'noto-sans-devanagari'],
  'NotoSansSC_400Regular.ttf': ['sc', 'noto-sans-sc'],
  'NotoSansJP_400Regular.ttf': ['jp', 'noto-sans-jp'],
  'NotoSansKR_400Regular.ttf': ['kr', 'noto-sans-kr'],
};
const font = (name: string) => readFileSync(require.resolve(`@expo-google-fonts/${FILES[name]![1]}/400Regular/${name}`));
const homePage = () => new Response('<!doctype html><script type="module" src="/assets/index.js"></script>');

/** A font that a page brings along, as browsers know it. */
class Face {
  readonly loaded: Promise<unknown>;
  constructor(readonly family: string, readonly source: unknown, readonly descriptors: object) {
    this.loaded = takesFonts ? Promise.resolve(this) : Promise.reject(new DOMException('No fonts from pages', 'NetworkError'));
  }
}

let fonts: typeof import('../src/fonts.ts');
let forgetFailures: typeof import('@jackofsome/kit').forgetFailures;
let faces: Face[];
let takesFonts: boolean;
/** Whether the page has the script that the home page starts with now. */
let isLatest: boolean;
/** What the site answers when it is asked for a font, and for its home page. */
let answer: (name: string) => Response | Promise<Response>;
let home: () => Response | Promise<Response>;
const asked = vi.fn(async (address: string, _options?: RequestInit) => (address === '/' ? home() : answer(nameOf(address))));
const nameOf = (address: string) => address.split('/').at(-1)!;
/** The fonts that were asked for, in this order, and how the browser's caches were to be used. */
const requests = () => asked.mock.calls.filter(([address]) => address !== '/')
  .map(([address, options]) => [FILES[nameOf(address)]![0], options?.cache] as const);

const whole = (name: string) => new Response(font(name));
const noConnection = () => Promise.reject(new TypeError('Failed to fetch'));
const problemOf = (promise: Promise<unknown>) => promise.then(() => null, (error) => error);

/** All letters are as wide as they are high. Next to each other two signs of Chinese share the empty half between them, as in Chrome. */
const measureText = (text: string) => ({ width: 100 * [...text].length - 50 * (text.match(/[、。」）](?=[、。「」（）\u3000])|\u3000(?=[「（])/g)?.length ?? 0) });

beforeEach(async () => {
  faces = [];
  takesFonts = isLatest = true;
  answer = whole;
  home = homePage;
  asked.mockClear();
  vi.stubGlobal('fetch', asked);
  vi.stubGlobal('FontFace', Face);
  vi.stubGlobal('document', {
    createElement: () => ({ getContext: () => ({ measureText }) }),
    querySelector: () => (isLatest ? {} : null),
    fonts: { add: (face: Face) => faces.push(face) },
  });
  // Each test starts as a page that has fetched nothing yet.
  vi.resetModules();
  ({ forgetFailures } = await import('@jackofsome/kit'));
  fonts = await import('../src/fonts.ts');
});
afterEach(() => void vi.unstubAllGlobals());

test('a font is fetched once, for the screen and for the file, however often the file is saved', async () => {
  const bytes = await fonts.documentFontBytes('arabic');
  const again = await fonts.documentFontBytes('arabic');
  expect(requests()).toEqual([['arabic', 'default']]);
  expect(again).toBe(bytes);
  expect(font('NotoSansArabic_400Regular.ttf').equals(bytes)).toBe(true);
  expect(faces).toHaveLength(1);
  expect(faces[0]!.source).toBe(bytes);
  // Without the range, the screen would show letters of other scripts in it too, where it has any.
  expect(faces[0]).toMatchObject({ family: 'Jackofsome document arabic', descriptors: { unicodeRange: expect.stringContaining('U+600-6FF') } });
});

test.each<[string, (name: string) => Response]>([
  ['the home page', homePage],
  ['half of the font', (name) => new Response(font(name).subarray(0, 100_000))],
  ['the font without its last bytes', (name) => new Response(font(name).subarray(0, -100))],
  ['an empty answer', () => new Response('')],
  ['an error', () => new Response('<h1>502 Bad Gateway</h1>', { status: 502 })],
])('%s is not taken for the font, and is not asked of the caches again', async (_, wrong) => {
  answer = wrong;
  expect(await problemOf(fonts.documentFontBytes('arabic'))).toMatchObject({ reason: 'failed' });
  expect(faces).toEqual([]);

  answer = whole;
  forgetFailures();
  expect(font('NotoSansArabic_400Regular.ttf').equals(await fonts.documentFontBytes('arabic'))).toBe(true);
  // The site is asked twice at once before anybody is told, and past the caches from the second time on.
  expect(requests()).toEqual([['arabic', 'default'], ['arabic', 'reload'], ['arabic', 'reload']]);
});

test('a missing connection is told apart', async () => {
  answer = home = noConnection;
  expect(await problemOf(fonts.documentFontBytes('base'))).toMatchObject({ reason: 'offline' });
});

test('a new version of the site has the same fonts, so nobody is asked to reload the page for one', async () => {
  isLatest = false;
  answer = noConnection;
  expect(await problemOf(fonts.documentFontBytes('base'))).toMatchObject({ reason: 'failed' });
});

test('the file gets its letters also from a browser that takes no fonts from pages', async () => {
  takesFonts = false;
  expect(font('Arimo_400Regular.ttf').equals(await fonts.documentFontBytes('base'))).toBe(true);
});

test('signs of Chinese are as wide next to each other as in the file, also where a canvas has them narrower', () => {
  expect(measureText('）、').width).toBe(150);
  expect(fonts.textWidth('）、', 'serif')).toBe(2);
  expect(fonts.textWidth('（株）「東京」、\u3000（注）。', 'serif')).toBe(13);
  expect(fonts.textWidth('Sofia', 'serif')).toBe(5);
  expect(fonts.textWidth('', 'serif')).toBe(0);
});
