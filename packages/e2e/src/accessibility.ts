import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import axe, { type NodeResult } from 'axe-core';

/** WCAG 2.0, 2.1 and 2.2, levels A and AA. */
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
/**
 * What axe asks for only if it is told to. A heading and a main part are how who listens to a page finds out where they are
 * and gets past the top of it. And who tells the computer what to press says the word that is written on the button.
 */
const MORE = ['page-has-heading-one', 'landmark-one-main', 'label-content-name-mismatch'];

/** Where axe looks at a page in another way than a person sees it, or cannot look at all. It has no setting for any of them. */
const CORRECTIONS = [
  // It guesses which fonts draw a whole word as one icon, and does not check the contrast of text in them. It takes
  // Arabic for such a font, because its letters join, and then says nothing about nearly all text on the page.
  ['function _isIconLigature(textVNode) {', 'function _isIconLigature(textVNode) { return false;'],
  // It asks what color the letters are filled with. In high contrast Chromium still answers with the one from our styles,
  // and draws them in another, which only `color` names.
  ["nodeStyle.getPropertyValue('-webkit-text-fill-color') || ", ''],
  // It asks for the elements that name another one, and Playwright does so too when it looks for something by its name. The
  // Firefox of Playwright crashes when both do, each from a world of its own. The attribute says the same.
  ["prop: 'ariaLabelledByElements',", ''],
] as const;
const axeSource = CORRECTIONS.reduce((source, [theirs, ours]) => {
  if (!source.includes(theirs)) throw new Error(`This version of axe has "${theirs}" in another place. Without the correction of it, texts are not checked rightly`);
  return source.replace(theirs, ours);
}, axe.source);

/** Whatever on the page a person with a disability could not see, reach or make sense of, one line for each. */
export async function findBarriers(page: Page, except?: string): Promise<string[]> {
  const rules = Object.fromEntries(MORE.map((rule) => [rule, { enabled: true }]));
  return [
    ...(await askAxe(page, (check) => check.options({ runOnly: { type: 'tag', values: RULES }, rules }), except)),
    ...(await page.evaluate(findNameless)),
    ...(await page.evaluate(findUnsaid)),
    ...(await page.evaluate(findRunTogether)),
    ...(await page.evaluate(findUnseenChoices)),
    ...(await page.evaluate(findPaleFrames, except)),
  ];
}

/** The same for what high contrast can hide: only the colors are others then. */
export async function findFaded(page: Page, except?: string): Promise<string[]> {
  const theirs = await page.evaluate(colorsOfChosen);
  return [
    ...(await askAxe(page, (check) => check.withRules('color-contrast'), except)).filter((barrier) => !barrier.includes(theirs)),
    ...(await page.evaluate(findUnseenChoices)),
    ...(await page.evaluate(findEdgeless)),
  ];
}

async function askAxe(page: Page, choose: (check: AxeBuilder) => AxeBuilder, except?: string): Promise<string[]> {
  await page.evaluate(untilAllHasCome);
  // The other mode opens a second page to put its results together. That is for pages with frames from elsewhere.
  const check = choose(new AxeBuilder({ page, axeSource })).setLegacyMode();
  if (except) check.exclude(except);
  const { violations, incomplete } = await check.analyze();
  const describe = (nodes: NodeResult[], rule: string) => nodes.map(({ target, failureSummary }) => `${rule} at ${target.join(' ')}. ${failureSummary?.replace(/\s+/g, ' ')}`);
  return [
    ...violations.flatMap(({ id, nodes }) => describe(nodes, id)),
    // What axe could not tell counts as well, or nobody would look at it. Only a sign with no letters in it, such as a minus, is let through.
    ...incomplete.flatMap(({ id, nodes }) => describe(nodes.filter(({ any }) => !any.some(({ data }) => data?.messageKey === 'nonBmp')), `${id}, which could not be decided,`)),
  ];
}

/** Runs in the page. A message fades in, and as long as it does, its letters are pale. Then it stays. */
async function untilAllHasCome(): Promise<void> {
  const ends = document.getAnimations().filter(({ playState, effect }) => playState === 'running' && effect!.getComputedTiming().endTime !== Infinity);
  await Promise.allSettled(ends.map((animation) => animation.finished));
}

/** Runs in the page. What says that it holds several things together, and not what they are. axe does not ask for that. */
function findNameless(): string[] {
  return [...document.querySelectorAll('[role=toolbar], [role=group], [role=application], [role=region], [role=tablist]')]
    .filter((element) => !element.getAttribute('aria-label') && !element.hasAttribute('aria-labelledby'))
    .map((element) => `the ${element.getAttribute('role')} "${element.textContent.slice(0, 40)}" has no name`);
}

/**
 * Runs in the page. What looks like a message, and is not read out when it comes. Who listens to the page is somewhere else on
 * it then. A `role="status"` with `aria-live="off"` is silent for itself, so it must have been said in another way: `<Status>` in the kit.
 */
function findUnsaid(): string[] {
  const readOut = '[role=alert], [role=status], [aria-live]';
  const { heard } = window as unknown as { heard: string[] };
  const isSilent = (message: HTMLElement) => {
    const [first] = message.innerText.trim().split(/\n+/);
    return message.closest('[role=status][aria-live=off]') !== null && !heard.some((words) => words.includes(first!.replace(/\s+/g, ' ').trim()));
  };
  return [...document.querySelectorAll<HTMLElement>('.notice, .error')]
    .filter((message) => message.getClientRects().length > 0 && ((!message.closest(readOut) && !message.querySelector(readOut)) || isSilent(message)))
    .map((message) => `the message "${message.textContent.slice(0, 60)}" is not read out`);
}

/**
 * Runs in the page. Two words of which a screen reader makes one, as in "9.6 kB214 × 130": they stand in two elements beside each
 * other, and only a style keeps them apart. NVDA was heard to do that in Chromium also with the spans in a flex box.
 */
function findRunTogether(): string[] {
  /** What begins a line of its own for a screen reader. */
  const lineOf = (element: Element): Element => {
    const { display, position } = getComputedStyle(element);
    const parent = element.parentElement;
    if (!parent || position !== 'static' || element.matches('button, a, select, label, [role]')) return element;
    const isSpan = element.matches('span, bdi, strong, b, i') && /flex$/.test(getComputedStyle(parent).display);
    return isSpan || /^(inline|contents)$/.test(display) ? lineOf(parent) : element;
  };
  const texts: { words: string; line: Element; element: Element; first: DOMRect; last: DOMRect }[] = [];
  const range = document.createRange();
  const walk = document.createTreeWalker(document.querySelector('main') ?? document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const element = walk.currentNode.parentElement!;
    if (element.getClientRects().length === 0 || element.closest('[aria-hidden=true], textarea, select, .said')) continue;
    range.selectNodeContents(walk.currentNode);
    const places = [...range.getClientRects()];
    if (places.length > 0) texts.push({ words: walk.currentNode.nodeValue!, line: lineOf(element), element, first: places[0]!, last: places.at(-1)! });
  }
  const isApart = (element: Element | null, line: Element): boolean =>
    element !== null && element !== line && (getComputedStyle(element, '::before').content !== 'none' || isApart(element.parentElement, line));
  return texts.flatMap(({ words, line, element, first }, index) => {
    const before = texts[index - 1];
    if (!before || before.line !== line || !/[\p{L}\p{N}]$/u.test(before.words) || !/^[\p{L}\p{N}]/u.test(words) || isApart(element, line)) return [];
    // Side by side without a gap they are one word for the eyes as well, such as one of which only a part has changed.
    if (Math.max(first.left - before.last.right, before.last.left - first.right) < 2) return [];
    return [`"${before.words}" and "${words}" are read out as one word`];
  });
}

/**
 * Runs in the page. What is chosen, and looks just like another of its kind that is not. axe asks only whether a screen
 * reader is told. Of a kind are those with the same class.
 */
function findUnseenChoices(): string[] {
  const look = (element: Element) => {
    // Of a copy: around the one that was clicked last the browser may draw a line, and that says something else.
    const copy = element.cloneNode() as Element;
    element.after(copy);
    const style = getComputedStyle(copy);
    const line = (part: 'border-top' | 'outline') => {
      const [width, kind, color] = ['width', 'style', 'color'].map((what) => style.getPropertyValue(`${part}-${what}`));
      return width === '0px' || kind === 'none' ? '' : `${width} ${kind} ${color}`;
    };
    const seen = [style.backgroundColor, style.color, line('border-top'), line('outline')].join();
    copy.remove();
    return seen;
  };
  return ['aria-pressed', 'aria-selected'].flatMap((state) => {
    const others = [...document.querySelectorAll(`[${state}=false]`)];
    return [...document.querySelectorAll(`[${state}=true]`)]
      .filter((chosen) => others.some((other) => other.className === chosen.className && look(other) === look(chosen)))
      .map((chosen) => `"${chosen.getAttribute('aria-label') ?? chosen.textContent}" is chosen, and looks like what is not`);
  });
}

/**
 * Runs in the page. What one writes in or chooses from, with a frame that hardly stands out from what it lies on. Nothing else
 * shows where an empty field is. WCAG 1.4.11 asks for 3 to 1, and axe looks only at letters.
 */
function findPaleFrames(except: string | undefined): string[] {
  const brush = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  /** What is seen of these colors, one on top of the other. The browser mixes them, since a style can name them in many ways. */
  const seen = (colors: string[]) => {
    for (const color of ['#fff', ...colors]) {
      brush.fillStyle = color;
      brush.fillRect(0, 0, 1, 1);
    }
    return brush.getImageData(0, 0, 1, 1).data;
  };
  const light = (colors: string[]) => {
    const [red, green, blue] = [...seen(colors)].map((value) => (value <= 10 ? value / 3294.6 : ((value / 255 + .055) / 1.055) ** 2.4));
    return .2126 * red! + .7152 * green! + .0722 * blue! + .05;
  };
  const behind = (element: Element | null): string[] => (element ? [...behind(element.parentElement), getComputedStyle(element).backgroundColor] : []);
  const frameOf = (element: Element | null, levels = 4): { around: Element; color: string } | undefined => {
    if (!element || levels === 0) return undefined;
    const style = getComputedStyle(element);
    const isThere = (line: 'outline' | 'border-top' | 'border-bottom') => style.getPropertyValue(`${line}-style`) !== 'none' && parseFloat(style.getPropertyValue(`${line}-width`)) > 0;
    if (isThere('outline')) return { around: element, color: style.outlineColor };
    if (isThere('border-top') && isThere('border-bottom')) return { around: element, color: style.borderTopColor };
    return frameOf(element.parentElement, levels - 1);
  };
  return [...document.querySelectorAll<HTMLInputElement>('input:not([type=hidden], [type=file], [type=range], [type=color]), textarea, select')].flatMap((field) => {
    const { appearance, opacity } = getComputedStyle(field);
    // The browser draws the frame around its own boxes for a check, and answers for it.
    if (field.disabled || field.getClientRects().length === 0 || opacity === '0' || (['checkbox', 'radio'].includes(field.type) && appearance !== 'none')) return [];
    if (except && field.closest(except)) return [];
    const name = field.getAttribute('aria-label') ?? field.labels?.[0]?.textContent ?? field.outerHTML.slice(0, 100);
    const frame = frameOf(field);
    // A list always shows what is chosen, and that it is one.
    if (!frame) return field.matches('select') ? [] : [`nothing shows where the field "${name}" is`];
    const under = behind(frame.around.parentElement);
    const lights = [light(under), light([...under, frame.color])];
    const contrast = Math.max(...lights) / Math.min(...lights);
    return contrast >= 3 ? [] : [`the frame around "${name}" hardly stands out, by ${contrast.toFixed(2)} to 1`];
  });
}

/**
 * Runs in the page. The colors that this person has for what is chosen, as axe writes them. No page knows a better pair. The
 * one that Firefox makes up when it is not to tell what the computer has, as in a test, is white on a light blue.
 */
function colorsOfChosen(): string {
  const text = document.body.appendChild(document.createElement('span'));
  text.style.cssText = 'forced-color-adjust: none; color: HighlightText; background: Highlight';
  const { color, backgroundColor } = getComputedStyle(text);
  text.remove();
  const [letters, behind] = [color, backgroundColor].map((value) => `#${value.match(/\d+/g)!.map((part) => Number(part).toString(16).padStart(2, '0')).join('')}`);
  return `foreground color: ${letters}, background color: ${behind},`;
}

/** Runs in the page. What floats over it with no line around. In high contrast there is no shadow, and it looks like a part of what is under it. */
function findEdgeless(): string[] {
  return [...document.querySelectorAll('main :not([data-said])')]
    .filter((element) => {
      const { position, borderTopStyle, outlineStyle } = getComputedStyle(element);
      return position === 'fixed' && element.getClientRects().length > 0 && borderTopStyle === 'none' && outlineStyle === 'none';
    })
    .map((element) => `"${element.textContent.slice(0, 40)}" floats over the page, and nothing shows where it ends`);
}
