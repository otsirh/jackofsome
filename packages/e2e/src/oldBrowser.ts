import type { Page, Request } from '@playwright/test';

/** The oldest browsers that the site is made for. README names them as well, and says who still has them. */
export const OLDEST = { chrome: 109, firefox: 115, safari: 16.4 };
export type Oldest = keyof typeof OLDEST;

/**
 * Where the real ones are: each in the image that Microsoft has made for the Playwright of its time, together with a system that
 * it runs on. A name can be given to something else one day, the digest behind it cannot. Firefox and Safari also need that same
 * version of Playwright in `packages/e2e/oldest`.
 */
export const IMAGES: Record<Oldest, string> = {
  chrome: 'mcr.microsoft.com/playwright:v1.29.2-jammy@sha256:2df913ba3ec87ae38fcb86e8a44df3dc74490f2349db86786a23a2ace7119cd1',
  firefox: 'mcr.microsoft.com/playwright:v1.36.2-jammy@sha256:5fbb29ea76328b5d07b3c545011378048f65056b942214fad0c5c231a67fbf85',
  safari: 'mcr.microsoft.com/playwright:v1.34.3-jammy@sha256:3efdf7b8df138c007310fc769c3e3432ea2362777b6e648b7b9ce0ba3ec89bcb',
};

/**
 * What browsers have learned since: the place where a script finds it, its names, and the first version of Chrome,
 * Firefox and Safari that has it. A number that is in doubt is rather too high, which only takes a function away for
 * longer than needed.
 *
 * What one of today's browsers still lacks needs no line here, because the tests run in that one too. As soon as all
 * three have learned something new it needs one, or no test can tell that an older browser has not.
 */
const LEARNED: [where: string, names: string, chrome: number, firefox: number, safari: number][] = [
  // The language.
  ['Array', 'fromAsync', 121, 115, 16.4],
  ['Array.prototype', 'toReversed toSorted toSpliced with', 110, 115, 16],
  // What all kinds of typed arrays have in common. It has no name of its own.
  ['Uint8Array.__proto__.prototype', 'toReversed toSorted with', 110, 115, 16],
  ['Uint8Array', 'fromBase64 fromHex', 140, 133, 18.2],
  ['Uint8Array.prototype', 'setFromBase64 setFromHex toBase64 toHex', 140, 133, 18.2],
  ['ArrayBuffer.prototype', 'maxByteLength resizable resize', 111, 128, 16.4],
  ['ArrayBuffer.prototype', 'detached transfer transferToFixedLength', 114, 122, 17.4],
  ['globalThis', 'Float16Array', 135, 129, 18.2],
  ['DataView.prototype', 'getFloat16 setFloat16', 135, 129, 18.2],
  ['Math', 'f16round', 135, 129, 18.2],
  ['Math', 'sumPrecise', 147, 137, 26.2],
  ['String.prototype', 'isWellFormed toWellFormed', 111, 119, 16.4],
  ['RegExp', 'escape', 136, 134, 18.2],
  ['Object', 'groupBy', 117, 119, 17.4],
  ['Map', 'groupBy', 117, 119, 17.4],
  ['Map.prototype', 'getOrInsert getOrInsertComputed', 145, 144, 26.2],
  ['WeakMap.prototype', 'getOrInsert getOrInsertComputed', 145, 144, 26.2],
  ['Set.prototype', 'difference intersection isDisjointFrom isSubsetOf isSupersetOf symmetricDifference union', 122, 127, 17],
  ['globalThis', 'Iterator', 122, 131, 18.4],
  ['Iterator.prototype', 'drop every filter find flatMap forEach map reduce some take toArray', 122, 131, 18.4],
  ['Iterator.prototype', 'includes join', 158, 159, 27],
  ['Promise', 'withResolvers', 119, 121, 17.4],
  ['Promise', 'try', 128, 134, 18.2],
  ['Error', 'captureStackTrace', 3, 138, 27],
  ['Error', 'isError', 134, 138, 26],
  ['JSON', 'isRawJSON rawJSON', 114, 135, 18.4],
  ['Intl', 'Segmenter', 87, 125, 14.1],
  ['Intl', 'DurationFormat', 129, 136, 16.4],
  ['globalThis', 'AsyncDisposableStack DisposableStack SuppressedError', 134, 141, 27],
  ['globalThis', 'Temporal', 144, 139, 27],

  // The page and its workers.
  ['AbortSignal', 'any', 116, 124, 17.4],
  ['Blob.prototype', 'bytes', 132, 128, 18],
  ['Request.prototype', 'bytes', 132, 128, 18],
  ['Response.prototype', 'bytes', 132, 128, 18],
  ['Response', 'json', 105, 115, 17],
  ['ReadableStream.prototype', 'values Symbol.asyncIterator', 124, 110, 27],
  ['URL', 'canParse', 120, 115, 17],
  ['URL', 'parse', 126, 126, 18],
  ['URLSearchParams.prototype', 'size', 113, 112, 17],
  ['CanvasRenderingContext2D.prototype', 'getContextAttributes', 73, 117, 15],
  ['CanvasRenderingContext2D.prototype', 'reset', 99, 113, 17],
  ['OffscreenCanvasRenderingContext2D.prototype', 'reset', 99, 113, 17],
  ['TextMetrics.prototype', 'fontBoundingBoxAscent fontBoundingBoxDescent', 87, 116, 11.1],
  ['CanvasRenderingContext2D.prototype', 'lang', 140, 145, 26.2],
  ['OffscreenCanvasRenderingContext2D.prototype', 'lang', 140, 145, 26.2],
  ['FileSystemFileHandle.prototype', 'createWritable', 86, 111, 26],
  ['FileSystemWritableFileStream.prototype', 'write', 86, 111, 26],
  ['globalThis', 'ImageDecoder', 94, 133, 27],
  ['globalThis', 'VideoFrame', 94, 130, 16.4],

  // The page alone.
  ['globalThis', 'ClipboardItem', 76, 127, 13.1],
  ['Clipboard.prototype', 'read write', 76, 127, 13.1],
  ['globalThis', 'cookieStore', 87, 140, 18.4],
  ['globalThis', 'navigation', 102, 147, 26.2],
  ['globalThis', 'Highlight', 105, 140, 17.2],
  ['CSS', 'highlights', 105, 140, 17.2],
  ['CSS', 'registerProperty', 78, 128, 16.4],
  ['Document', 'parseHTMLUnsafe', 126, 128, 17.4],
  ['Document.prototype', 'caretPositionFromPoint', 128, 20, 26.2],
  ['Document.prototype', 'startViewTransition', 111, 144, 18],
  ['Element.prototype', 'ariaExpanded ariaHasPopup ariaHidden ariaLabel ariaMultiSelectable ariaOrientation ariaSelected role', 103, 119, 12.1],
  ['Element.prototype', 'ariaControlsElements', 135, 136, 16.4],
  ['Element.prototype', 'checkVisibility', 105, 106, 17.4],
  ['Element.prototype', 'currentCSSZoom', 128, 126, 27],
  ['Element.prototype', 'getHTML', 125, 128, 18.2],
  ['Element.prototype', 'setHTMLUnsafe', 124, 123, 17.4],
  ['HTMLDialogElement.prototype', 'requestClose', 134, 139, 18.4],
  ['HTMLElement.prototype', 'hidePopover popover showPopover togglePopover', 114, 125, 17],
  ['Navigator.prototype', 'gpu', 144, 141, 26],
  ['PointerEvent.prototype', 'getCoalescedEvents', 58, 59, 27],
];

/** The same for selectors: by what they are known, and one that has it. For a style it is enough that such a rule is left out, but a script gets an error. */
const LEARNED_SELECTORS: [part: string, selector: string, chrome: number, firefox: number, safari: number][] = [
  [':has(', ':has(a)', 105, 121, 15.4],
  [' of ', ':nth-child(1 of a)', 111, 113, 9],
  [':dir(', ':dir(ltr)', 120, 49, 16.4],
  [':user-', ':user-invalid', 119, 88, 16.5],
  [':popover-open', ':popover-open', 114, 125, 17],
  [':state(', ':state(on)', 125, 126, 17.4],
];

/** And for what a style can say, each with an example. */
const LEARNED_VALUES: [part: string, example: string, chrome: number, firefox: number, safari: number][] = [
  ['color-mix(', 'color: color-mix(in oklab, red, blue)', 111, 113, 16.2],
  ['light-dark(', 'color: light-dark(red, blue)', 123, 120, 17.5],
  ['float:inline-', 'float: inline-start', 118, 55, 15],
];

export type Missing = [where: string, name: string][];

const isMissing = (chrome: number, firefox: number, safari: number) => chrome > OLDEST.chrome || firefox > OLDEST.firefox || safari > OLDEST.safari;

/** What at least one of the oldest browsers does not have. */
export const MISSING: Missing = LEARNED
  .filter(([, , ...since]) => isMissing(...since))
  .flatMap(([where, names]) => names.split(' ').map((name): [string, string] => [where, name]));
export const MISSING_SELECTORS = LEARNED_SELECTORS
  .filter(([, , ...since]) => isMissing(...since))
  .map(([part, selector]) => ({ part, selector }));
export const MISSING_VALUES = LEARNED_VALUES
  .filter(([, , ...since]) => isMissing(...since))
  .map(([part, example]) => ({ part, example }));

/**
 * What the list says that this one of the oldest browsers has, and it does not have. The other way round does no harm: `ageBrowser()`
 * takes away more than it would have to. WebKit 16.4 has twelve such things, among them `URL.canParse()`.
 */
export function findOverrated(page: Page, browser: Oldest): Promise<string[]> {
  const at = Object.keys(OLDEST).indexOf(browser);
  const has = (since: number[]) => since[at]! <= OLDEST[browser];
  const functions = LEARNED.filter(([, , ...since]) => has(since)).flatMap(([where, names]) => names.split(' ').map((name) => [where, name] as const));
  const selectors = LEARNED_SELECTORS.filter(([, , ...since]) => has(since)).map(([, selector]) => `selector(${selector})`);
  const values = LEARNED_VALUES.filter(([, , ...since]) => has(since)).map(([, example]) => `(${example})`);
  return page.evaluate(({ functions, styles }) => {
    const find = (path: string) => path.split('.').reduce<unknown>((place, name) => place && Reflect.get(Object(place), name), globalThis);
    return [
      ...functions.filter(([where, name]) => !(((name.startsWith('Symbol.') ? find(name) : name) as PropertyKey) in Object(find(where) ?? {}))).map((one) => one.join('.')),
      ...styles.filter((style) => !CSS.supports(style)),
    ];
  }, { functions, styles: [...selectors, ...values] });
}

/**
 * What an old browser makes of a style, which has to be in the form that the build gives it. A rule with a selector that it does
 * not know is left out, together with all others in the same list. Only in `:is()` and `:where()` it passes over that one alone.
 * A value that it does not know is left out too. But if there is a `var()` in it, the browser finds out too late, and has nothing.
 * And Chrome before version 115 reads `safe center`, but in a flexbox it centers all the same. Before version 123 it reads
 * `paint-order` too, and paints the outline of a letter over the letter all the same. Safari has always gone by that.
 * Safari 16.4 gives a box that is as wide as what is in it, and that has a place of its own, up to the whole width of the
 * window, however far from the edges it is told to stay.
 */
export function ageStyle(css: string, { isSafari = false } = {}): string {
  const [selectors, values] = [MISSING_SELECTORS, MISSING_VALUES].map((all) => all.map(({ part }) => part)) as [string[], string[]];
  const hasAny = (text: string, parts: string[]) => parts.some((part) => text.includes(part));
  return css
    .replaceAll(/\bsafe (?=center|end|flex-end)/g, '')
    .replaceAll(/\bpaint-order:[^;}]*;?/g, (order) => (isSafari ? order : ''))
    .replaceAll(/@supports\s+(not\b)?([^{]+)\{/g, (rule, not: string | undefined, asked: string) =>
      (hasAny(asked.replaceAll(': ', ':'), [...selectors, ...values]) ? `@media ${not ? 'all' : 'not all'}{` : rule))
    .replaceAll(/([^{}]+)\{([^{}]*)\}/g, (_, list: string, declarations: string) => {
      if (!list.startsWith('@') && hasAny(replaceCalls(list, [':is(', ':where('], ''), selectors)) return '';
      const left = declarations.split(';').filter((one) => !hasAny(one, values) || one.includes('var('));
      const isFree = isSafari && left.some((one) => /^\s*position:\s*(absolute|fixed)/.test(one));
      const fitted = isFree ? left.map((one) => one.replace(/^(\s*)width:\s*fit-content/, '$1width:max-content').replace(/^(\s*)max-width:(.*)/, '$1max-width:min(100%,$2)')) : left;
      return `${list}{${fitted.map((one) => replaceCalls(one, values, 'var(--nothing)')).join(';')}}`;
    });
}

/** Puts something else in the place of each of these, with all that is in its brackets. */
function replaceCalls(text: string, names: string[], other: string): string {
  let made = '';
  for (let at = 0; at < text.length;) {
    const name = names.find((name) => text.startsWith(name, at));
    made += name ? other : text[at];
    at += name?.length ?? 1;
    for (let open = name ? 1 : 0; open > 0 && at < text.length; at++) open += text[at] === '(' ? 1 : text[at] === ')' ? -1 : 0;
  }
  return made;
}

/**
 * Makes this browser as old as the oldest ones that the site is made for, in the page and in its workers. For before the
 * page is opened. It takes functions away, and what the scripts and the styles ask for, and does as they did where that was
 * seen to matter. Whether an old browser can read a script at all does not show in a new one.
 */
export async function ageBrowser(page: Page): Promise<void> {
  const isSafari = isWebkit(page);
  await giveUpOnLostScripts(page);
  await page.addInitScript(forget, MISSING);
  await page.addInitScript(misread, MISSING_SELECTORS.map(({ part }) => part));
  // Seen in Chrome 109: it asks before a page is left only if the event has been given a value.
  await page.addInitScript(() => void (BeforeUnloadEvent.prototype.preventDefault = () => {}));
  await page.route('**/*.css', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: ageStyle(await response.text(), { isSafari }) });
  });
  // A worker has functions of its own. The site starts every one from a script made in the page (see `guard.ts`), and this
  // one goes first in it. It has to be an import: what a script imports runs before the script itself.
  await page.route('**/old-browser.js', (route) => route.fulfill({ contentType: 'text/javascript', body: `(${forget})(${JSON.stringify(MISSING)});` }));
  await page.addInitScript(() => {
    const make = URL.createObjectURL;
    URL.createObjectURL = (thing) => {
      const isScript = thing instanceof Blob && thing.type === 'text/javascript';
      const first = `import ${JSON.stringify(new URL('/old-browser.js', location.href))};`;
      return make.call(URL, isScript ? new Blob([first, thing], { type: thing.type }) : thing);
    };
  });
}

const isWebkit = (page: Page) => page.context().browser()?.browserType().name() === 'webkit';

/**
 * Seen in Chrome 109 and Firefox 115: a script that has not come, or something else in its place, is written down, and for as
 * long as the page is there nobody gets that script any more. What is fetched, and not asked for as a script, comes as ever.
 * In Safari only what another script imports is written down, and it does that by itself to this day.
 */
async function giveUpOnLostScripts(page: Page): Promise<void> {
  if (isWebkit(page)) return;
  const lost = new Set<string>();
  const giveUp = (request: Request) => {
    // Whoever leaves a page stops what is on its way there, and that is told only when the next page has been asked for.
    const isStopped = request.failure()?.errorText.includes('ABORTED');
    if (request.resourceType() === 'script' && !isStopped) lost.add(request.url());
  };
  page.on('requestfailed', giveUp);
  page.on('response', (response) => {
    if (!response.ok() || !response.headers()['content-type']?.includes('javascript')) giveUp(response.request());
  });
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) lost.clear();
  });
  await page.route('**/*.js', (route, request) =>
    request.resourceType() === 'script' && lost.has(request.url()) ? route.abort() : route.fallback());
}

/** Runs in the page, and in its workers. */
function forget(missing: Missing): void {
  const find = (path: string) => path.split('.').reduce<unknown>((place, name) => place && Reflect.get(Object(place), name), globalThis);
  // All the places before anything goes. One of them, `Iterator`, goes too.
  const found = missing.map(([where, name]) => [find(where), name.startsWith('Symbol.') ? find(name) : name] as [object | undefined, PropertyKey]);
  for (const [place, name] of found) if (place) Reflect.deleteProperty(place, name);
}

/** Runs in the page. What asks for one of these selectors gets the error that it would get in an old browser. */
function misread(parts: string[]): void {
  for (const { prototype } of [Element, Document, DocumentFragment]) {
    for (const name of ['closest', 'matches', 'querySelector', 'querySelectorAll'] as const) {
      const ask = Reflect.get(prototype, name) as ((selector: string) => unknown) | undefined;
      if (!ask) continue;
      Reflect.set(prototype, name, function (this: unknown, selector: string) {
        if (parts.some((part) => String(selector).includes(part))) throw new DOMException(`'${selector}' is not a valid selector`, 'SyntaxError');
        return ask.call(this, selector);
      });
    }
  }
}
