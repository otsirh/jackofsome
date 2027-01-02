import type { Page } from '@playwright/test';

/** WCAG 1.4.12: extensions do this to every page for people who read more easily when letters, words and lines are further apart. */
const SPREAD_OUT = '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important } p { margin-bottom: 2em !important }';

/**
 * Names whatever does not fit on the screen: what sticks out, is cut off, squeezed, or lies on something else. It looks
 * three times: at the text as it is, spread out, and twice as large as browsers usually have it.
 */
export const findMisfits = (page: Page): Promise<string[]> => page.evaluate(lookOver, SPREAD_OUT);

/** Runs in the page. */
async function lookOver(spreadOut: string): Promise<string[]> {
  /** The pages of a document, or an image. They are as wide as the person wants them, and what is on them has its place there. */
  const PAPER = '[class*="viewer"], [class*="picture"]';
  /** What else is made to be scrolled: the lines of a comparison, code, a text box. */
  const SCROLLED = `${PAPER}, [class*="scroller"], pre, textarea`;
  const CONTROLS = 'button, a, input, select, textarea';
  const root = document.documentElement;

  /** Chrome 109 has other names for the two, and passes over those that it does not know. */
  const IN_SIGHT = { visibilityProperty: true, opacityProperty: true, checkVisibilityCSS: true, checkOpacity: true };
  /** Not so what is there for a screen reader alone, cut down to one pixel. */
  const isSeen = (element: Element) =>
    isVisible(element) && !element.parentElement?.closest(PAPER)
    && !(element.clientWidth === 1 && element.clientHeight === 1);
  const isVisible = (element: Element) => {
    if (element.checkVisibility) return element.checkVisibility(IN_SIGHT);
    // Safari 16.4 has to be asked for one thing after the other.
    if (element.getClientRects().length === 0 || getComputedStyle(element).visibility !== 'visible') return false;
    for (let at: Element | null = element; at; at = at.parentElement) if (getComputedStyle(at).opacity === '0') return false;
    return true;
  };
  const nameOf = (element: Element) => {
    const { innerText, labels, title, ariaLabel, id } = element as HTMLInputElement;
    const text = (innerText || labels?.[0]?.innerText || ariaLabel || title || id || element.getAttribute('class') || '').trim().replace(/\s+/g, ' ');
    return element === root ? 'the page' : `<${element.localName}> ${text.slice(0, 40)}`;
  };
  /** What stands in a row with text can go on in the next line, and has a box in each. In Safari what an ellipsis hides has none. */
  const boxesOf = (thing: Element | Range) => [...thing.getClientRects()].filter(({ width }) => width > 0);

  /** A word that a browser does not part by itself: Chinese or Japanese goes on in the next line anywhere, and so does what comes after a hyphen. */
  const WHOLE = /^[^-‐–—/\u00ad\u200b\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}]{1,30}$/u;

  /** How large letters are unless a style says something else, in pixels. That is 16, or what the person has set in the browser. */
  const usual = parseFloat(getComputedStyle(root).fontSize);
  const LARGE = 32;

  /** If letters are large, a long word `mayPart`: it can be wider than the whole screen. */
  const misfits = (mayPart = usual > 16): string[] => {
    const found = new Set<string>();
    /** Compares a thing with everything that it is in, up to the window or to what can be scrolled to it. */
    const check = (name: string, box: DOMRect, holder: Element) => {
      for (let at = holder; at !== root; at = at.parentElement!) {
        if (at.matches(SCROLLED)) return;
        const { display, position, overflowY, textOverflow } = getComputedStyle(at);
        if (display !== 'inline' && display !== 'contents') {
          // The name of a file is cut short on purpose, and can be read in full elsewhere.
          if (textOverflow === 'ellipsis') return;
          const own = at.getBoundingClientRect();
          const across = Math.max(box.right - own.right, own.left - box.left);
          if (across > 1) return void found.add(`${name} sticks out of ${nameOf(at)} by ${Math.round(across)}`);
          // A letter may reach over the line that it is in, but not by much.
          const down = Math.max(box.bottom - own.bottom, own.top - box.top) - box.height * 0.2;
          if (down > 1 && (at.matches(CONTROLS) || overflowY === 'hidden')) return void found.add(`${name} is cut off by ${nameOf(at)}`);
        }
        // It has its place wherever it was put, and not among what is around it.
        if (position === 'absolute' || position === 'fixed') break;
      }
      const over = Math.max(box.right - root.clientWidth, -box.left);
      if (over > 1) found.add(`${name} sticks out of the window by ${Math.round(over)}`);
    };

    /** The part of a box that is in sight. What has been scrolled away, or cut short with an ellipsis, lies on nothing. */
    const inSight = ({ left, right, top, bottom }: DOMRect, holder: Element) => {
      for (let at = holder; at !== root; at = at.parentElement!) {
        const { overflowX, overflowY } = getComputedStyle(at);
        const own = at.getBoundingClientRect();
        if (overflowX !== 'visible') [left, right] = [Math.max(left, own.left), Math.min(right, own.right)];
        if (overflowY !== 'visible') [top, bottom] = [Math.max(top, own.top), Math.min(bottom, own.bottom)];
      }
      return { left, right, top, bottom };
    };
    /** Everything that somebody reads or presses, and the layer of the page that it is in. */
    const things: { name: string; box: ReturnType<typeof inSight>; control: Element | null; layer: Element | null }[] = [];
    const layerOf = (element: Element) => {
      let at: Element | null = element;
      while (at && !/absolute|fixed|sticky/.test(getComputedStyle(at).position)) at = at.parentElement;
      return at;
    };
    /** Whether some of it can be seen: not if it is cut down to one pixel together with what it is in. */
    const isShown = (boxes: Iterable<DOMRect>, holder: Element) =>
      [...boxes].some((box) => {
        const { left, right, top, bottom } = inSight(box, holder);
        return right - left > 2 && bottom - top > 2;
      });
    /** What a button has to show: a sign, or words. */
    const saysSomething = (button: Element) => {
      if ([...button.querySelectorAll('svg, img')].some((sign) => isSeen(sign) && isShown(sign.getClientRects(), sign.parentElement!))) return true;
      const texts = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const holder = texts.currentNode.parentElement!;
        const range = document.createRange();
        range.selectNode(texts.currentNode);
        if (isSeen(holder) && isShown(range.getClientRects(), holder)) return true;
      }
      return false;
    };
    for (const element of [root, ...document.querySelectorAll('body *')]) {
      if (!isSeen(element)) continue;
      // Where there is little room, a button leaves out its words. If its sign goes with them, nobody knows what it is for.
      if (element.matches('button, a') && element.querySelector('svg, img') && !saysSomething(element)) found.add(`${nameOf(element)} is there, but nothing is to be seen on it`);
      const { overflowX, textOverflow } = getComputedStyle(element);
      const wide = element.scrollWidth - element.clientWidth;
      const canCut = element === root || (overflowX !== 'visible' && textOverflow !== 'ellipsis' && !element.matches(`${SCROLLED}, input, select`));
      if (canCut && wide > 1) found.add(`${nameOf(element)} is wider inside than outside by ${wide}`);
      // Beside a long text these give way, although their style says how wide they are.
      if (element.matches('[type="checkbox"], svg')) {
        const { width, height } = element.getBoundingClientRect();
        if (height - width > 1) found.add(`${element.matches('svg') ? `the icon in ${nameOf(element.parentElement!)}` : nameOf(element)} is squeezed`);
      }
      if (!element.matches(`${CONTROLS}, ${SCROLLED}, img, svg, canvas, progress`)) continue;
      for (const box of boxesOf(element)) {
        check(nameOf(element), box, element.parentElement!);
        if (element.matches(CONTROLS)) things.push({ name: nameOf(element), box: inSight(box, element.parentElement!), control: element, layer: layerOf(element) });
      }
    }
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text = texts.currentNode as Text;
      const holder = text.parentElement!;
      if (!text.data.trim() || holder.closest('option, textarea, pre, script, style') || !isSeen(holder)) continue;
      const range = document.createRange();
      // Word by word: a space at the end of a line may hang over it.
      for (const { 0: word, index } of text.data.matchAll(/\S+/g)) {
        range.setStart(text, index);
        range.setEnd(text, index + word.length);
        const boxes = boxesOf(range);
        if (!mayPart && boxes.length > 1 && WHOLE.test(word) && !holder.closest(SCROLLED) && boxes.at(-1)!.top >= boxes[0]!.bottom) found.add(`"${word}" is broken in two`);
        for (const box of boxes) {
          check(`"${word.slice(0, 40)}"`, box, holder);
          if (!holder.closest(CONTROLS)) things.push({ name: `"${word.slice(0, 40)}"`, box: inSight(box, holder), control: null, layer: layerOf(holder) });
        }
      }
    }
    // Undo and Redo, or the buttons for one kind of thing: they go on in the next row together, unless a row has no room for all.
    const GROUP = '[class*="group"]';
    for (const group of root.querySelectorAll(GROUP)) {
      // A large one may be given up for the smaller ones in it.
      if (getComputedStyle(group).display === 'contents' && group.querySelector(GROUP)) continue;
      const parts = [...group.children].filter(isSeen).map((part) => ({ name: nameOf(part), box: part.getBoundingClientRect() }));
      let row: Element = group;
      while (getComputedStyle(row).display === 'contents') row = row.parentElement!;
      const { paddingLeft, paddingRight, columnGap } = getComputedStyle(row);
      const room = row.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      // Without one it is not 0 but `normal`.
      const gap = parseFloat(columnGap) || 0;
      const needed = parts.reduce((sum, { box }) => sum + box.width + gap, -gap);
      const torn = parts.find(({ box }, index) => index > 0 && box.top >= parts[index - 1]!.box.bottom);
      if (torn && needed <= room) found.add(`${torn.name} is not in the row of what it belongs to`);
    }
    things.forEach((one, index) => {
      for (const other of things.slice(index + 1)) {
        if (one.layer !== other.layer || one.control === other.control || one.control?.contains(other.control)) continue;
        const across = Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left);
        const down = Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top);
        if (across > 2 && down > 4) found.add(`${one.name} and ${other.name} lie on each other`);
      }
    });
    return [...found];
  };

  /** Whatever has letters in it, and how large they are. */
  const letters = () => new Map([...document.querySelectorAll('body *')]
    .filter((element) => isSeen(element) && (element.matches('input, select, textarea') || [...element.childNodes].some((node) => node instanceof Text && node.data.trim())))
    .map((element) => [element, parseFloat(getComputedStyle(element).fontSize)]));

  /**
   * Does what the browser does if the person has set it to larger letters. Only Firefox lets a test set that, and not while
   * it runs (`apps/web/e2e/usual-size.spec.ts`). `em` in the conditions for a window is as large as `rem` everywhere else.
   */
  const enlarge = (rules: CSSRuleList, undo: (() => void)[]) => {
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule) {
        const { media } = rule;
        const before = media.mediaText;
        media.mediaText = before.replace(/[\d.]+(?=r?em)/g, (size) => String((Number(size) * LARGE) / usual));
        undo.push(() => (media.mediaText = before));
      }
      if ('cssRules' in rule) enlarge(rule.cssRules as CSSRuleList, undo);
    }
  };

  // The letters of a new language may be on their way, once the page is laid out.
  root.getBoundingClientRect();
  await document.fonts.ready;
  const asItIs = misfits();

  const sheet = new CSSStyleSheet();
  sheet.replaceSync(spreadOut);
  document.adoptedStyleSheets.push(sheet);
  const spread = misfits();
  document.adoptedStyleSheets.pop();

  const large: string[] = [];
  if (usual < LARGE) {
    const before = letters();
    const undo = [() => (root.style.fontSize = '')];
    root.style.fontSize = `${LARGE}px`;
    for (const { cssRules } of document.styleSheets) enlarge(cssRules, undo);
    large.push(...misfits(true));
    for (const [element, size] of letters()) if (size <= before.get(element)!) large.push(`${nameOf(element)} stays as small as it was`);
    for (const step of undo) step();
  }

  return [...asItIs, ...spread.map((misfit) => `with the text spread out, ${misfit}`), ...large.map((misfit) => `with the text twice as large, ${misfit}`)];
}
