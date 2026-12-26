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
    ...(await page.evaluate(findUnseenChoices)),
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
  return [...document.querySelectorAll('[role=toolbar], [role=group], [role=region], [role=tablist]')]
    .filter((element) => !element.getAttribute('aria-label') && !element.hasAttribute('aria-labelledby'))
    .map((element) => `the ${element.getAttribute('role')} "${element.textContent.slice(0, 40)}" has no name`);
}

/**
 * Runs in the page. What looks like a message, and is not read out when it comes. Who listens to the page is somewhere else on
 * it then. One that only repeats what has been read out says so with `aria-live="off"`.
 */
function findUnsaid(): string[] {
  const readOut = '[role=alert], [role=status], [aria-live]';
  return [...document.querySelectorAll('.notice, .error')]
    .filter((message) => message.getClientRects().length > 0 && !message.closest(readOut) && !message.querySelector(readOut))
    .map((message) => `the message "${message.textContent.slice(0, 60)}" is not read out`);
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
  return [...document.querySelectorAll('main *')]
    .filter((element) => {
      const { position, borderTopStyle, outlineStyle } = getComputedStyle(element);
      return position === 'fixed' && element.getClientRects().length > 0 && borderTopStyle === 'none' && outlineStyle === 'none';
    })
    .map((element) => `"${element.textContent.slice(0, 40)}" floats over the page, and nothing shows where it ends`);
}
