import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import axe, { type NodeResult } from 'axe-core';

/** WCAG 2.0, 2.1 and 2.2, levels A and AA. */
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * axe guesses which fonts draw a whole word as one icon, and does not check the contrast of text in them. It takes
 * Arabic for such a font, because its letters join, and then says nothing about nearly all text on the page.
 */
const GUESS = 'function _isIconLigature(textVNode) {';
const axeSource = axe.source.replace(GUESS, `${GUESS} return false;`);
if (axeSource === axe.source) throw new Error('This version of axe has its guess about icon fonts in another place. Without turning it off, Arabic is not checked');

/** Whatever on the page a person with a disability could not see, reach or make sense of, one line for each. */
export async function findBarriers(page: Page, except?: string): Promise<string[]> {
  // The other mode opens a second page to put its results together. That is for pages with frames from elsewhere.
  const check = new AxeBuilder({ page, axeSource }).withTags(RULES).setLegacyMode();
  if (except) check.exclude(except);
  const { violations, incomplete } = await check.analyze();
  const describe = (nodes: NodeResult[], rule: string) => nodes.map(({ target, failureSummary }) => `${rule} at ${target.join(' ')}. ${failureSummary?.replace(/\s+/g, ' ')}`);
  return [
    ...violations.flatMap(({ id, nodes }) => describe(nodes, id)),
    // What axe could not tell counts as well, or nobody would look at it. Only a sign with no letters in it, such as a minus, is let through.
    ...incomplete.flatMap(({ id, nodes }) => describe(nodes.filter(({ any }) => !any.some(({ data }) => data?.messageKey === 'nonBmp')), `${id}, which could not be decided,`)),
  ];
}
