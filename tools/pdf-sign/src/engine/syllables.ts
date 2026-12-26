/*
 * In the scripts of India and Sri Lanka a syllable is drawn as a whole: its letters join, hang below each other and change
 * places. A font has the rules for that, and fontkit goes by them almost as HarfBuzz does, which lays out text in most
 * browsers. Where it does not, a name in the file would have other shapes than on the screen, or its signs in other
 * places. So that is put right here, from outside. The numbers and names of features are those of
 * https://learn.microsoft.com/typography/opentype/spec
 */

/** A shape on its way through fontkit. */
interface GlyphInfo {
  id: number;
  codePoints: number[];
  features: Record<string, true>;
  isBase: boolean;
  isMark: boolean;
  isLigated: boolean;
  isMultiplied: boolean;
  ligatureID: number | null;
  ligatureComponent: number | null;
  /** What it is in its syllable. Only in the scripts that are laid out by syllables. */
  shaperInfo: { category: number; position: number; syllable: number } | null;
}
/** Whether a shape is what a rule asks for in this place. */
type Fits = (asked: unknown, glyph: GlyphInfo) => boolean;
/** What puts one shape in the place of another. */
interface Substitution {
  glyphs: GlyphInfo[];
  currentFeature: string;
  glyphIterator: { index: number; cur: GlyphInfo | null; shouldIgnore(glyph: GlyphInfo): boolean; peekIndex(count: number): number };
  applyFeatures(features: string[], glyphs: GlyphInfo[], positions: unknown): void;
  applyLookup(type: number, table: unknown): boolean;
  applyChainingContext(table: unknown): boolean;
  match(place: number, sequence: unknown[], fits: Fits, found?: number[]): number[] | boolean;
}
/** The part of fontkit that goes by the rules of a font. */
export interface Engine {
  glyphInfos: GlyphInfo[];
  plan: { unicodeScript?: string; indicConfig: { rephMode: string; rephPos: number } };
  GSUBProcessor: Substitution | null;
  setup(run: unknown): void;
}

/** The numbers that fontkit has for the sign that joins a letter to the next one, and for an "r" above the letter after it. */
const [VIRAMA, REPH] = [1 << 4, 1 << 15];
/** And those for the places just before the letter that a syllable is built on, and just after it. */
const [BEFORE_MAIN, AFTER_MAIN] = [1 << 3, 1 << 5];
/** Not even in these scripts do the rules of these features end with the syllable. */
const ACROSS_SYLLABLES = ['rlig', 'calt', 'clig', 'liga', 'rclt'];

const isJoiner = (code: number) => code === 0x200c || code === 0x200d;
const isZwj = (glyph: GlyphInfo | undefined) => glyph?.codePoints[0] === 0x200d;
const isInWord = (code: number) => /[\p{L}\p{M}\p{Cf}]/u.test(String.fromCodePoint(code));

export function mendSyllables(font: { glyphForCodePoint(code: number): { id: number }; _layoutEngine: { engine?: Engine } }): void {
  const { engine } = font._layoutEngine;
  const rules = engine?.GSUBProcessor;
  if (!engine || !rules) return;
  let hasJoiner = false;
  /** Which place each shape has in the text, before fontkit moves any. */
  let typed = new Map<GlyphInfo, number>();

  const setup = engine.setup.bind(engine);
  engine.setup = (run) => {
    setup(run);
    hasJoiner = engine.glyphInfos.some(({ codePoints }) => isJoiner(codePoints[0]!));
    typed = new Map(engine.glyphInfos.map((glyph, index) => [glyph, index]));
    // In Sinhala an "r" goes above the next letter only where a ZWJ asks for it. fontkit knows nothing about this script.
    if (engine.plan.unicodeScript === 'Sinhala') {
      engine.plan.indicConfig = { ...engine.plan.indicConfig, rephMode: 'Explicit', rephPos: AFTER_MAIN };
    }
  };

  const applyFeatures = rules.applyFeatures.bind(rules);
  rules.applyFeatures = (features, glyphs, positions) => {
    // Bengali has a vowel sign with another form at the start of a word. fontkit takes most syllables for one.
    if (features.includes('init')) {
      for (const [index, glyph] of glyphs.entries()) {
        // Arabic has a feature of this name too, which is about something else.
        if (!glyph.features.init || !glyph.shaperInfo) continue;
        const before = glyphs.slice(0, index).findLast(({ codePoints }) => codePoints.length > 0);
        if (before && isInWord(before.codePoints[0]!)) delete glyph.features.init;
      }
    }
    // fontkit also tries out rules on shapes that are in no syllable.
    if (features.includes('pref') && engine.plan.unicodeScript === 'Khmer' && glyphs[0]?.shaperInfo) {
      glyphs.splice(0, glyphs.length, ...syllablesOf(glyphs).flatMap((syllable) => inKhmerOrder(syllable, typed)));
    }
    applyFeatures(features, glyphs, positions);
    if (features.includes('ccmp') && hasJoiner && engine.plan.unicodeScript === 'Kannada') swapZwj(glyphs);
    // After this one, vowel signs and an "r" move to where they are drawn, which is told by the viramas on the way.
    if (features.includes('cfar')) {
      for (const [index, glyph] of glyphs.entries()) {
        const [info, next] = [glyph.shaperInfo, glyphs[index + 1]];
        if (!info) continue;
        // One that has become a part of another shape is none any more, and one before a ZWJ belongs to the letter before it.
        const isPassed = glyph.isLigated ? info.category !== REPH : info.category === VIRAMA && isZwj(next) && next!.shaperInfo?.syllable === info.syllable;
        if (isPassed) glyph.shaperInfo = { ...info, category: 0 };
      }
    }
  };

  const applyLookup = rules.applyLookup.bind(rules);
  rules.applyLookup = (type, table) => {
    const { glyphs, glyphIterator } = rules;
    const { cur: glyph, index } = glyphIterator;
    if (!glyph) return applyLookup(type, table);
    if (type === 4) {
      // A letter in one shape with its signs is still a letter, and the other signs on it stay as they are. fontkit does so
      // only if there is nothing but signs in a shape.
      const { isMark } = glyph;
      glyph.isMark ||= glyph.isBase;
      const isApplied = applyLookup(type, table);
      glyph.isMark = isMark;
      // If a joiner comes first in a shape, fontkit takes all of it for one and hides it.
      const { codePoints } = glyphs[index]!;
      codePoints.sort((a, b) => Number(isJoiner(a)) - Number(isJoiner(b)));
      return isApplied;
    }
    const { ligatureID } = glyph;
    const count = glyphs.length;
    const isApplied = applyLookup(type, table);
    if (type === 2 && glyphs.length > count) {
      // One shape has been taken apart into several. fontkit notes that on all but the first of them.
      glyph.isMultiplied = true;
      // If the first is a virama again, vowel signs have to find it.
      if (glyph.shaperInfo?.category === VIRAMA && glyph.id === font.glyphForCodePoint(glyph.codePoints[0]!).id) glyph.isLigated = false;
      // The signs on it go on all of them.
      if (ligatureID) {
        for (const part of glyphs.slice(index, index + glyphs.length - count + 1)) Object.assign(part, { ligatureID, ligatureComponent: 0 });
      }
    }
    return isApplied;
  };

  // A rule can ask for several letters, and also for what stands before them and after them.
  const applyChainingContext = rules.applyChainingContext.bind(rules);
  /** What is looked for: 0 is what stands before the letters of a rule, 1 these letters, and 2 what stands after them. */
  let part: number | undefined;
  rules.applyChainingContext = (table) => {
    part = 0;
    const isApplied = applyChainingContext(table);
    part = undefined;
    return isApplied;
  };
  const match = rules.match.bind(rules);
  rules.match = (place, sequence, fitsAnywhere, found) => {
    const syllable = rules.glyphIterator.cur?.shaperInfo?.syllable;
    const isAcross = ACROSS_SYLLABLES.includes(rules.currentFeature);
    // Most rules would find some of it in the next syllable, where it means something else.
    const fits: Fits = syllable === undefined || isAcross ? fitsAnywhere : (asked, glyph) => glyph.shaperInfo?.syllable === syllable && fitsAnywhere(asked, glyph);
    if (part === undefined || !hasJoiner) return match(place, sequence, fits, found);
    // Before the letters is a place less than nothing, even if a rule asks for nothing there.
    part = place < 0 || Object.is(place, -0) ? 0 : part + 1;
    const { glyphIterator } = rules;
    const { index, shouldIgnore } = glyphIterator;
    const result = match(place, sequence, fits, found);
    if (result || part === 1 || !glyphIterator.cur?.shaperInfo) return result;
    if (place > 0) glyphIterator.index = glyphIterator.peekIndex(place - 1);
    // Before the letters and after them a ZWJ does not count, nor does a ZWNJ to a rule that is not about syllables.
    const isPassed = isAcross ? ({ codePoints }: GlyphInfo) => isJoiner(codePoints[0]!) : isZwj;
    glyphIterator.shouldIgnore = (glyph) => isPassed(glyph) || shouldIgnore.call(glyphIterator, glyph);
    const isFound = match(Math.min(place, 1), sequence, fits);
    Object.assign(glyphIterator, { index, shouldIgnore });
    return isFound;
  };
}

/**
 * What is drawn before a Khmer letter has to be there before the rules for what hangs on it are applied: a vowel sign, and
 * then an "r" that is typed as hanging on it too. The rest stays as it was typed. fontkit brings the "r" there too late,
 * and with the vowel sign it takes along the signs that follow it.
 */
function inKhmerOrder(syllable: GlyphInfo[], typed: Map<GlyphInfo, number>): GlyphInfo[] {
  const glyphs = [...syllable].sort((a, b) => (typed.get(a) ?? 0) - (typed.get(b) ?? 0));
  const codes = glyphs.map(({ codePoints }) => codePoints[0] ?? 0);
  const r = codes.findIndex((code, index) => code === 0x17d2 && codes[index + 1] === 0x179a);
  const isOfR = (index: number) => r >= 0 && (index === r || index === r + 1);
  const isVowel = (index: number) => codes[index]! >= 0x17c1 && codes[index]! <= 0x17c3;
  for (const [index, glyph] of glyphs.entries()) if (isOfR(index)) glyph.shaperInfo!.position = BEFORE_MAIN;
  return [
    ...glyphs.filter((_, index) => isVowel(index)),
    ...glyphs.filter((_, index) => isOfR(index)),
    ...glyphs.filter((_, index) => !isVowel(index) && !isOfR(index)),
  ];
}

/** Before Unicode had a rule for it, a Kannada "r" that is not drawn above the next letter was typed with the ZWJ in another place. */
function swapZwj(glyphs: GlyphInfo[]): void {
  for (const [first, virama, zwj] of syllablesOf(glyphs)) {
    if (first!.codePoints[0] !== 0xcb0 || virama?.codePoints[0] !== 0xccd || !isZwj(zwj)) continue;
    glyphs.splice(glyphs.indexOf(virama), 2, zwj!, virama);
  }
}

function syllablesOf(glyphs: GlyphInfo[]): GlyphInfo[][] {
  const syllables: GlyphInfo[][] = [];
  for (const glyph of glyphs) {
    const last = syllables.at(-1);
    if (last && last[0]!.shaperInfo?.syllable === glyph.shaperInfo?.syllable) last.push(glyph);
    else syllables.push([glyph]);
  }
  return syllables;
}
