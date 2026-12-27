import { direction, LANGS, type Lang } from '@jackofsome/kit';

const page = document.documentElement;
/** The language that the site itself has given the page last. */
let own = page.lang;
let isRewritten = false;

/**
 * Whether a program that translates the page has been at it. Chrome, Edge and the extension of Google leave a `<font>`
 * wherever they were, and the site has none. Firefox gives the page the language that it translates to. Safari translates
 * the names in the menu of languages, though they are marked as not to be translated. And where one of the texts that React
 * holds is gone, nobody else can have taken it: nothing in the site ever does. What has been seen once is remembered, because
 * after a change of the language there may be no trace of it.
 */
const wasRewritten = (missing?: Node): boolean => (isRewritten ||= missing instanceof Text
  || page.lang !== own
  || document.querySelector('font') !== null
  || Array.from(document.querySelectorAll<HTMLOptionElement>('.shell-lang option')).some(({ value, text }) => text !== LANGS[value as Lang]));

/** Tells the browser in which language the page is. */
export function setPageLang(lang: Lang): void {
  wasRewritten();
  page.lang = own = lang;
  page.dir = direction(lang);
}

/**
 * The last resort on a page that the browser translates. No text of the site stands beside anything else, so React keeps
 * hold of all that it has written: README, "Pages that the browser translates". But one may have been missed, or a program
 * does to the page what nobody has thought of. Then React does not find what it wants to take away, or to put something
 * before, and gives up the whole tool, with the work in it. Here it goes on instead: an old text may stay on the page, or a
 * new one stand in the wrong place. On a page that nobody has rewritten all is as ever, and the console always says what
 * was not in its place, so that no mistake of the site is hidden.
 */
export function keepWhole(): void {
  const { removeChild, insertBefore } = Node.prototype;
  const isAstray = (node: Node, from: Node): boolean => {
    if (node.parentNode === from || !wasRewritten(node)) return false;
    console.error(`A translation has moved a part of the page: ${node.nodeName}`);
    return true;
  };

  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (!isAstray(child, this)) return removeChild.call(this, child) as T;
    child.parentNode?.removeChild(child);
    return child;
  };
  Node.prototype.insertBefore = function <T extends Node>(this: Node, child: T, next: Node | null): T {
    let place = next;
    // Before whatever is around it by now, or else at the end: better in the wrong place than not on the page.
    if (next && isAstray(next, this)) while (place && place.parentNode !== this) place = place.parentNode;
    return insertBefore.call(this, child, place) as T;
  };
}
