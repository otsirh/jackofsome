/** These ask for any font of a kind, and there always is one. What comes after it in a list is never asked for. */
const OF_A_KIND = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-.*|math|emoji|fangsong|-apple-system|blinkmacsystemfont|initial|var\(.*)$/i;

/** Of many scripts, because a font that lacks the letters in the drawing is there all the same. */
const LETTERS = 'Ag1ЯжΩδאשعسनमกส中あ한';
/** With so many different letters it is certain, and nobody asks for more fonts in one drawing. */
const [MOST_LETTERS, MOST_FONTS] = [120, 40];

/** What the letters in a drawing ask for. */
interface Asked {
  /** Fonts by their names. The first of a list that there is counts. */
  lists: string[][];
  /** Each of the letters once. */
  letters: string;
  /** The fonts that are in the drawing itself, as they are written there. */
  own: { rules: string; parts: Element[] };
}

/** The fonts that letters in a drawing ask for by name, if they are there to be seen. */
export function fontsAskedIn(root: Element): Asked {
  const lists = new Map<string, string[]>();
  const letters = new Set(LETTERS);
  // The words of a sheet are not there to be seen.
  const withWords = [...root.querySelectorAll('text, text *, foreignObject :not(style, script)')].flatMap((part) => {
    const words = [...part.childNodes].map((node) => (node instanceof Text ? node.data.slice(0, 1000).trim() : '')).join('');
    return words ? [{ part, words }] : [];
  });
  const rules = withWords.length === 0 ? [] : [...root.querySelectorAll('style')].flatMap(({ textContent }) => {
    // Not the sheet that it may have itself: no page shows this document, and an older browser need not have read it.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(textContent);
    return [...sheet.cssRules];
  });
  const lookOf = reader(rules.filter((rule) => rule instanceof CSSStyleRule), root);
  for (const { part, words } of withWords) {
    const { fonts, isGone, isVisible } = lookOf(part);
    const names = namesIn(fonts);
    if (isGone || !isVisible || names.length === 0 || lists.size === MOST_FONTS) continue;
    lists.set(names.join(), names);
    for (const letter of words) if (letters.size < MOST_LETTERS) letters.add(letter);
  }
  return {
    lists: [...lists.values()],
    letters: [...letters].join(''),
    own: {
      rules: rules.filter((rule) => rule instanceof CSSFontFaceRule).map(({ cssText }) => cssText).join(''),
      // CorelDRAW writes them as shapes, which Safari knows as a font.
      parts: [...root.querySelectorAll('font > font-face')].map((face) => face.parentElement!),
    },
  };
}

function namesIn(list: string): string[] {
  const names = list.split(',').map((name) => name.replace(/["'\\]/g, '').trim());
  const end = names.findIndex((name) => OF_A_KIND.test(name));
  return names.slice(0, end < 0 ? undefined : end).filter(Boolean);
}

/** How the letters in a part of a drawing look, as far as the parts around it have a say in that. */
interface Look {
  fonts: string;
  isVisible: boolean;
  isGone: boolean;
}

/**
 * Tells how a part of a drawing looks. The browser does not, because the drawing is on no page. But it has read the sheets,
 * and says which parts a rule is for.
 */
function reader(rules: CSSStyleRule[], root: Element): (part: Element) => Look {
  const size = root.querySelectorAll('*').length;
  /** What is said about a part itself: in its own `style`, else in a sheet, else in an attribute. */
  const said = (name: string, attribute = name) => {
    const inSheets = new Map<Element, string>();
    const ordered = rules.flatMap(({ selectorText, style }) => {
      const value = style.getPropertyValue(name);
      // At each comma, but not within brackets: `:is(a, b)`.
      return value ? selectorText.split(/,(?![^(]{0,200}\))/).map((selector) => ({ selector, value, weight: weightOf(selector) })) : [];
    }).sort((one, other) => one.weight - other.weight);
    if (ordered.length * size > 2e7) throw new Error('It would take longer to find out than to draw it');
    for (const { selector, value } of ordered) for (const part of partsFor(selector, root)) inSheets.set(part, value);
    return (part: Element) => {
      const own = part.hasAttribute('style') && (part as SVGElement).style?.getPropertyValue(name);
      const value = own || inSheets.get(part) || part.getAttribute(name) || part.getAttribute(attribute) || '';
      return /^(inherit|unset|revert)/.test(value) ? '' : value;
    };
  };
  // A web page in the drawing may still have `<font face="…">`, as draw.io writes it.
  const [fontsOf, visibilityOf, displayOf] = [said('font-family', 'face'), said('visibility'), said('display')];

  const known = new Map<Element | null, Look>([[null, { fonts: '', isVisible: true, isGone: false }]]);
  const lookOf = (part: Element | null): Look => {
    const before = known.get(part);
    if (before) return before;
    const around = lookOf(part!.parentElement);
    const visibility = visibilityOf(part!);
    const look = {
      fonts: fontsOf(part!) || around.fonts,
      isVisible: visibility ? visibility === 'visible' : around.isVisible,
      isGone: around.isGone || displayOf(part!) === 'none',
    };
    known.set(part, look);
    return look;
  };
  return lookOf;
}

/** How much a rule counts: more for a single part than for a class, and more for that than for a kind. Of two alike, the later one does. */
function weightOf(selector: string): number {
  const count = (kind: RegExp) => selector.match(kind)?.length ?? 0;
  return count(/#/g) * 1e6 + count(/[.[:]/g) * 1e3 + count(/[\w-]+/g);
}

function partsFor(selector: string, root: Element): Iterable<Element> {
  try {
    return root.ownerDocument.querySelectorAll(selector);
  } catch {
    return []; // It names a namespace, and only a sheet may do that.
  }
}
