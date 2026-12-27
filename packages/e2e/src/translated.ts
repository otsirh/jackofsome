import type { Page } from '@playwright/test';
import { expect } from './expect.ts';
import type { OpenOptions, Site } from './site.ts';

/**
 * The browsers that translate a page. No test can turn the real thing on: it needs a service on the network, or a language
 * that has to be fetched first. So this imitates what they do to the page, as far as one can read about it (December 2026).
 *
 * - Chrome: texts that stand side by side become one, and then a pair of `<font>` takes the place of each part of it. What
 *   the site has written is no longer on the page. Edge does much the same. Google keeps its script to itself, and this is
 *   how those describe it whose pages it broke: issue 11538 of React, and the package `translation-resilience`.
 * - Firefox: a paragraph is translated as a whole. All that is in it is taken out and put back, with the translation in the
 *   first of the old texts. Those left over stay out. A text that stands alone, or that changes later, gets other words where
 *   it is (`updateElement()` in `translations-document.sys.mjs`).
 * - Safari: the texts that stand in a row are one sentence. All of it is taken out, new texts take the place of the old ones,
 *   and what holds none of them does not come back, such as an icon in between (`replace()` in `TextManipulationController.cpp`).
 *   Of the options of a list, of a `title` and its like, and of a field with `type="text"` that nobody has typed in yet, it does
 *   not ask whether they are to be translated (for fields that is bug 270495 of WebKit).
 *
 * All of them go on with what comes or changes later.
 */
export type Translator = 'Chrome' | 'Firefox' | 'Safari';

const DOTS = '\u0308';
/** In the language of the imitation every letter has two dots above it. So whatever is translated can be told, and turned back. */
const inDots = (text: string): string => text.replace(/\p{L}/gu, `$&${DOTS}`);

export interface Person {
  page: Page;
  site: Site;
  /** What a text of the site is called on the page of this person. */
  say: (text: string) => string;
}

/** The same page twice: one person has it as it is, and the browser of the other one translates it. */
export class Twins {
  private readonly people: readonly [Person, Person];
  /** The one whose page is translated. */
  readonly translated: Person;

  constructor(plain: Omit<Person, 'say'>, translated: Omit<Person, 'say'>, private readonly translator: Translator) {
    this.translated = { ...translated, say: inDots };
    this.people = [{ ...plain, say: (text) => text }, this.translated];
  }

  async open(address: string, options?: OpenOptions): Promise<void> {
    await this.both(({ site }) => site.open(address, options));
    await this.translated.page.evaluate(translate, { translator: this.translator, dots: DOTS });
  }

  /** Both do the same, at the same time. */
  async both(act: (person: Person) => Promise<unknown>): Promise<void> {
    await Promise.all(this.people.map(act));
  }

  /**
   * Waits until the page says this, and then checks that both read the same, apart from the translation: no text that was
   * left behind, and none that is gone. And that the translation has kept away from the words of the person, which in these
   * tests all begin with "zebra", and from nothing else. The test goes on if something is wrong, so that one run names everything.
   */
  async expectSame(says: string): Promise<void> {
    // It need not be seen: on a phone there is no room for some of it.
    await expect(this.people[0].page.getByText(says).first()).toBeAttached();
    await expect.configure({ soft: true }).poll(async () => {
      const [plain, translated] = await Promise.all(this.people.map(({ page }) => page.evaluate(read, DOTS)));
      return [...differences(plain!, translated!), ...await this.translated.page.evaluate(misjudge, { translator: this.translator, dots: DOTS })];
    }, { message: `What is wrong on the translated page, where the other one says “${says}”`, timeout: 5000 }).toEqual([]);
  }
}

function differences(plain: string[], translated: string[]): string[] {
  const without = (texts: string[], others: string[]) => {
    const left = [...others];
    return texts.filter((text) => {
      const at = left.indexOf(text);
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    });
  };
  const [lacking, instead] = [without(plain, translated), without(translated, plain)];
  if (lacking.length + instead.length === 0 && String(plain) !== String(translated)) return ['The texts are in another order'];
  return [...lacking.map((text) => `lacks ${text}`), ...instead.map((text) => `has instead ${text}`)];
}

/** Runs in the page. */
function translate({ translator, dots }: { translator: Translator; dots: string }): void {
  const NAMES = ['title', 'aria-label', 'placeholder', 'alt'];
  const inDots = (text: string) => text.replace(new RegExp(`\\p{L}(?!${dots})`, 'gu'), `$&${dots}`);
  const isLeftOut = (node: Node) => Boolean((node instanceof Element ? node : node.parentElement)?.closest('script, style, textarea, svg, [translate="no"]'));
  /** What the translation has written, and where. Whatever else stands there by now is new. */
  const written = new WeakMap<Text, string>();
  const write = (text: Text, words: string) => {
    text.data = inDots(words);
    written.set(text, text.data);
    return text;
  };
  const isNew = (node: Node): node is Text => node instanceof Text && /\S/.test(node.data) && written.get(node) !== node.data && !isLeftOut(node);
  const newTexts = () => {
    const found: Text[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (isNew(walker.currentNode)) found.push(walker.currentNode);
    return found;
  };

  const isInline = (element: Element) => !(element instanceof SVGElement) && ['inline', 'none'].includes(getComputedStyle(element).display);
  const isOneParagraph = (element: Element): boolean =>
    [...element.childNodes].every((child) => child instanceof Text || (child instanceof Element && isInline(child) && isOneParagraph(child)));
  const merge = (element: Element) => {
    const parts: (string | Element)[] = [];
    for (const child of element.childNodes) {
      if (child instanceof Element) parts.push(child);
      else if (typeof parts.at(-1) === 'string') parts.push(`${parts.pop() as string}${child.textContent}`);
      else parts.push(child.textContent!);
    }
    const texts = [...element.childNodes].filter((child) => child instanceof Text);
    element.replaceChildren();
    for (const part of parts) {
      if (typeof part !== 'string') merge(part);
      element.append(typeof part === 'string' ? write(texts.shift()!, part) : part);
    }
  };
  const inPieces = (node: Node): void => {
    if (isLeftOut(node)) return;
    if (node instanceof Text) return void (/\S/.test(node.data) && written.get(node) !== node.data && write(node, node.data));
    if (!(node instanceof Element) || !/\S/.test(node.textContent)) return;
    const hasWords = [...node.childNodes].some((child) => child instanceof Text && /\S/.test(child.data));
    const isWhole = isOneParagraph(node) && (hasWords || !node.querySelector('[translate="no"]'));
    if (isWhole) merge(node);
    else for (const child of [...node.childNodes]) inPieces(child);
  };

  /** For Safari: the new texts that stand in a row, with the pictures, the fields and the words of the person between them. */
  const sentences = () => {
    const found: Node[][] = [[]];
    const end = () => void found.push([]);
    const walk = (node: Node): void => {
      if (node instanceof Text && written.get(node) === node.data) end();
      else if (node instanceof Text && /\S/.test(node.data)) found.at(-1)!.push(node);
      if (!(node instanceof HTMLElement) || node.matches('script, style')) return;
      if (node.matches('img, input, select, textarea, progress, [role="img"]')) return void found.at(-1)!.push(node);
      const { display, position, float } = getComputedStyle(node);
      const isInRow = /^(?:inline|contents)/.test(display) || /absolute|fixed/.test(position) || float !== 'none';
      const isApart = !isInRow || node.matches('button, br') || (node.matches('span, a, li') && display === 'inline-block');
      if (isApart) end();
      node.childNodes.forEach(walk);
      if (isApart) end();
    };
    walk(document.body);
    return found.map((row) => row.slice(row.findIndex(isNew), row.findLastIndex(isNew) + 1)).filter((row) => row.length > 0);
  };

  /** Fields that a person has typed in. */
  const typedIn = new WeakSet<EventTarget>();
  document.addEventListener('input', ({ target }) => target && typedIn.add(target), true);
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;

  const ways: Record<Translator, (news: Node[]) => void> = {
    Chrome() {
      document.body.normalize();
      for (const text of newTexts()) {
        for (const part of text.data.split(/(\d+)/)) {
          if (part === '') continue;
          const [outer, inner] = [document.createElement('font'), document.createElement('font')];
          for (const { style } of [outer, inner]) style.verticalAlign = 'inherit';
          inner.append(write(new Text(), part));
          outer.append(inner);
          text.before(outer);
        }
        text.remove();
      }
    },
    Firefox(news) {
      for (const node of news) if (node.isConnected) inPieces(node);
    },
    Safari() {
      for (const row of sentences()) {
        const range = document.createRange();
        range.setStartBefore(row[0]!);
        range.setEndAfter(row.at(-1)!);
        for (const element of (range.commonAncestorContainer as Element).querySelectorAll('*')) {
          if (range.intersectsNode(element) && element.hasChildNodes() && !row.some((part) => element.contains(part) || part.contains(element))) element.remove();
        }
        for (const text of row) if (isNew(text)) text.replaceWith(write(new Text(), text.data));
      }
      for (const option of document.querySelectorAll('option')) if (option.text !== inDots(option.text)) option.textContent = inDots(option.text);
      for (const field of document.querySelectorAll<HTMLInputElement>('input[type="text"]')) {
        if (!typedIn.has(field) && field.value !== inDots(field.value)) setValue.call(field, inDots(field.value));
      }
    },
  };

  const observer = new MutationObserver((records) => go(records.flatMap(({ type, target, addedNodes }) => (type === 'childList' ? [...addedNodes] : [target]))));
  const go = (news: Node[]) => {
    // What it changes itself is no news.
    observer.disconnect();
    ways[translator](news);
    for (const element of document.body.querySelectorAll(NAMES.map((name) => `[${name}]`).join())) {
      if (translator !== 'Safari' && element.closest('[translate="no"]')) continue;
      for (const name of NAMES) {
        const words = element.getAttribute(name);
        if (words && words !== inDots(words)) element.setAttribute(name, inDots(words));
      }
    }
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributeFilter: NAMES });
  };
  // Chrome and Firefox say on the page in which language it is now, and Safari does not.
  if (translator !== 'Safari') document.documentElement.lang = 'sv';
  if (translator === 'Chrome') document.documentElement.classList.add('translated-ltr');
  go([document.body]);
}

/**
 * Runs in the page. All that is there, turned back if it was translated: the texts of every element that has some of its own,
 * its names, and what stands in a field. An element with none of these is only named. If it is gone, React will look for it in vain.
 * Pictures are left out: a page of a document is drawn when it comes into sight, and on one of the two that may be sooner.
 */
function read(dots: string): string[] {
  return [...document.body.querySelectorAll('*:not(script, style, font, canvas, img)')].flatMap((element) => {
    const hasWords = [...element.childNodes].some((child) => (child instanceof Text ? /\S/.test(child.data) : (child as Element).localName === 'font'));
    const isField = element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && !['file', 'checkbox', 'radio'].includes(element.type));
    const said = [hasWords && element.textContent, isField && element.value, ...['title', 'aria-label', 'placeholder', 'alt'].map((name) => element.getAttribute(name))]
      .filter((text) => typeof text === 'string' && text !== '');
    return (said.length > 0 ? said : ['']).map((text) => `<${element.localName}> ${(text as string).replaceAll(dots, '').replace(/\s+/g, ' ').trim()}`.trim());
  });
}

/** Runs in the page. Names the words of the person that were translated, and those of the site that were not. */
function misjudge({ translator, dots }: { translator: Translator; dots: string }): string[] {
  const found = new Set<string>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const { data, parentElement } = walker.currentNode as Text;
    // Every language stands in the menu under its own name. And of an option Safari does not ask whether it may translate it.
    if (parentElement!.closest(translator === 'Safari' ? 'script, style, textarea, option' : 'script, style, textarea, .shell-lang')) continue;
    const text = data.replaceAll(dots, '').trim();
    if (data.includes(dots)) {
      if (text.includes('zebra')) found.add(`translates what is not its own: ${text}`);
      // A single letter is no word: it is one that the person typed, or part of the number of a character. Nor is the name of an encoding.
    } else if (/\p{L}{2}/u.test(text.replace(location.host + location.pathname, '').replace(/\w*zebra[\w.-]*|jackofsome|UTF-\w+/g, ''))) {
      found.add(`does not translate: ${text}`);
    }
  }
  for (const { value } of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) {
    if (value.includes(dots)) found.add(`translates what stands in a field: ${value.replaceAll(dots, '')}`);
  }
  return [...found];
}
