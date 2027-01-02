import arimoUrl from '@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf?url';
import caveatUrl from '@expo-google-fonts/caveat/400Regular/Caveat_400Regular.ttf?url';
import marckUrl from '@expo-google-fonts/marck-script/400Regular/MarckScript_400Regular.ttf?url';
import arabicUrl from '@expo-google-fonts/noto-sans-arabic/400Regular/NotoSansArabic_400Regular.ttf?url';
import armenianUrl from '@expo-google-fonts/noto-sans-armenian/400Regular/NotoSansArmenian_400Regular.ttf?url';
import bengaliUrl from '@expo-google-fonts/noto-sans-bengali/400Regular/NotoSansBengali_400Regular.ttf?url';
import devanagariUrl from '@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf?url';
import ethiopicUrl from '@expo-google-fonts/noto-sans-ethiopic/400Regular/NotoSansEthiopic_400Regular.ttf?url';
import georgianUrl from '@expo-google-fonts/noto-sans-georgian/400Regular/NotoSansGeorgian_400Regular.ttf?url';
import gujaratiUrl from '@expo-google-fonts/noto-sans-gujarati/400Regular/NotoSansGujarati_400Regular.ttf?url';
import gurmukhiUrl from '@expo-google-fonts/noto-sans-gurmukhi/400Regular/NotoSansGurmukhi_400Regular.ttf?url';
import jpUrl from '@expo-google-fonts/noto-sans-jp/400Regular/NotoSansJP_400Regular.ttf?url';
import kannadaUrl from '@expo-google-fonts/noto-sans-kannada/400Regular/NotoSansKannada_400Regular.ttf?url';
import khmerUrl from '@expo-google-fonts/noto-sans-khmer/400Regular/NotoSansKhmer_400Regular.ttf?url';
import krUrl from '@expo-google-fonts/noto-sans-kr/400Regular/NotoSansKR_400Regular.ttf?url';
import laoUrl from '@expo-google-fonts/noto-sans-lao/400Regular/NotoSansLao_400Regular.ttf?url';
import malayalamUrl from '@expo-google-fonts/noto-sans-malayalam/400Regular/NotoSansMalayalam_400Regular.ttf?url';
import mathUrl from '@expo-google-fonts/noto-sans-math/400Regular/NotoSansMath_400Regular.ttf?url';
import scUrl from '@expo-google-fonts/noto-sans-sc/400Regular/NotoSansSC_400Regular.ttf?url';
import sinhalaUrl from '@expo-google-fonts/noto-sans-sinhala/400Regular/NotoSansSinhala_400Regular.ttf?url';
import symbols2Url from '@expo-google-fonts/noto-sans-symbols-2/400Regular/NotoSansSymbols2_400Regular.ttf?url';
import symbolsUrl from '@expo-google-fonts/noto-sans-symbols/400Regular/NotoSansSymbols_400Regular.ttf?url';
import tamilUrl from '@expo-google-fonts/noto-sans-tamil/400Regular/NotoSansTamil_400Regular.ttf?url';
import teluguUrl from '@expo-google-fonts/noto-sans-telugu/400Regular/NotoSansTelugu_400Regular.ttf?url';
import thaiUrl from '@expo-google-fonts/noto-sans-thai/400Regular/NotoSansThai_400Regular.ttf?url';
import { keepAsking, loadOnce, rememberBlocks, type TextBlock } from '@jackofsome/kit';
import { useEffect, useReducer } from 'react';
import { cellFont } from './editor/cell-font.ts';
import { linesOnPage, type Size } from './editor/place.ts';
import { inCells, type InCell } from './engine/cells.ts';
import { isFromRight } from './engine/direction.ts';
import { lettersIn } from './engine/letters.ts';
import { marksFont } from './engine/marks.ts';
import { missingFonts } from './engine/needed.ts';
import { FONT_RANGES, fontOrder, type DrawingFontId, type FontId } from './engine/scripts.ts';
import { fitText, sizeInCells, type Fit, type Reach } from './engine/text.ts';
import { charactersOf } from './engine/truetype.ts';
import type { TextItem, TextWidget } from './engine/types.ts';

/** The fonts written into the PDF. The editor shows text in the same files. */
const documentUrls: Record<FontId, string> = {
  base: arimoUrl, arabic: arabicUrl,
  devanagari: devanagariUrl, bengali: bengaliUrl, gurmukhi: gurmukhiUrl, gujarati: gujaratiUrl, tamil: tamilUrl, telugu: teluguUrl,
  kannada: kannadaUrl, malayalam: malayalamUrl, sinhala: sinhalaUrl,
  thai: thaiUrl, lao: laoUrl, khmer: khmerUrl, georgian: georgianUrl, armenian: armenianUrl, ethiopic: ethiopicUrl,
  symbols: symbolsUrl, symbols2: symbols2Url, math: mathUrl,
  sc: scUrl, jp: jpUrl, kr: krUrl,
};
const documentFamily = (id: DrawingFontId) => `Jackofsome document ${id}`;

/** For CSS: the same fonts, in the same order, as the export uses for this text. */
export const documentFontFamily = (text: string, lang: string): string =>
  [...fontOrder(text, lang).map((id) => `"${documentFamily(id)}"`), 'Arial', 'sans-serif'].join(', ');

const context = document.createElement('canvas').getContext('2d')!;

/** After a sign of Chinese or Japanese. Chrome makes two of them next to each other narrower on a canvas, and in the file they are not. */
const AFTER_SIGN = /(?<=[\u3000-\u301f\u30fb\uff00-\uff60])/;

/** How wide a text is in this font family, at a font size of 1. */
export function textWidth(text: string, family: string): number {
  context.font = `100px ${family}`;
  return text.split(AFTER_SIGN).reduce((width, part) => width + context.measureText(part).width, 0) / 100;
}

/** How far a text goes above its line and below it in this font family, at a font size of 1. In a size as large as this one no browser rounds it. */
function textReach(text: string, family: string): Reach {
  context.font = `1000px ${family}`;
  const { actualBoundingBoxAscent: above, actualBoundingBoxDescent: below } = context.measureText(text);
  return { above: above / 1000, below: below / 1000 };
}

/** The document fonts that have arrived, each with the characters it has. */
const here = new Map<FontId, ReadonlySet<number>>();
/** Those that have not come once, or have come as something else. */
const doubtful = new Set<FontId>();

/** How many have arrived. What was measured before that has to be measured again. */
export const fontsHere = (): number => here.size;

/** How a text goes into a field of the form, in the fonts that are here. */
export function fitField(widget: TextWidget, text: string, lang: string): Fit {
  const family = documentFontFamily(text, lang);
  return fitText(widget, text, (line) => textWidth(line, family), (line) => textReach(line, family));
}

/** How a text goes into a field that has a cell for each letter. */
export interface CellFit {
  size: number;
  letters: InCell[];
  /** So many cells of a text that is longer than its field are to the left of it, until somebody goes to them. */
  before: number;
}

/** The same for a field with cells. The file has the letters that it has cells for, and here the others can be gone to. */
export function fitCells({ width, height, inset, fontSize, maxLength, align }: TextWidget, text: string, lang: string): CellFit {
  const family = documentFontFamily(text, lang);
  const side = ['left', 'center', 'right'].indexOf(align);
  const reaches = inCells(text, maxLength, side).map(({ text }) => ({ width: textWidth(text, family), ...textReach(text, family) }));
  const cells = Math.max(maxLength, lettersIn(text).length);
  return {
    size: sizeInCells({ height, inset, fontSize }, width / maxLength, reaches),
    letters: inCells(text, cells, side),
    before: isFromRight(text) ? cells - maxLength : 0,
  };
}

const cellFonts = new Set<number>();

/** For CSS: a font in which every letter is so many ems wide, and nothing is to be seen. */
export function cellFontFamily(width: number): string {
  const thousandths = Math.round(width * 1000);
  const name = `JackofsomeCells${thousandths}`;
  if (!cellFonts.has(thousandths)) {
    cellFonts.add(thousandths);
    bring(new FontFace(name, cellFont(name, thousandths / 1000)));
  }
  // Where a browser takes no fonts from pages, the letters are at least all as wide as each other.
  return `${name}, monospace`;
}

const known = rememberBlocks();

/** A text in the lines that it has on a page of this size, in the fonts that are here. */
export function textBlock(item: TextItem, page: Size, lang: string): TextBlock {
  return known([item.size, item.room, page.width, page.height, lang, fontsHere(), item.text].join(' '), () => {
    const family = documentFontFamily(item.text, lang);
    return linesOnPage(item, page, (line, size) => textWidth(line, family) * size);
  });
}

/**
 * What joins two letters or keeps them apart, and is not seen. Some fonts have rules for it, and in Chrome these find nothing
 * that is outside of the range. It is not in the table, because no font is fetched for it.
 */
const JOINERS = 'U+200C-200D';

function bring(face: FontFace): void {
  // Some browsers are set to take no fonts from pages. The text on the screen is then in another one, and the file is right.
  face.loaded.catch(() => {});
  document.fonts.add(face);
}

const show = (id: DrawingFontId, bytes: Uint8Array<ArrayBuffer>): void =>
  bring(new FontFace(documentFamily(id), bytes, id === 'base' ? {} : { unicodeRange: `${FONT_RANGES[id]}, ${JOINERS}` }));

/**
 * A font as it goes into the PDF. From then on the screen shows text in it too. It is given to the browser for that,
 * and not left to it: a browser would fetch it once more, and also for text that never gets into the file.
 */
export const documentFontBytes = loadOnce(async (id: FontId) => {
  try {
    // What a browser has kept of a wrong answer, it would give again.
    const answer = await fetch(documentUrls[id], { cache: doubtful.has(id) ? 'reload' : 'default' });
    const bytes = new Uint8Array(await answer.arrayBuffer());
    here.set(id, charactersOf(bytes));
    show(id, bytes);
    // The font for check marks is not fetched, so it comes along with the one that every file needs.
    if (id === 'base') show('marks', marksFont());
    return bytes;
  } catch (error) {
    doubtful.add(id);
    throw error;
  }
}, { inEveryVersion: true });

/** Resolves when every font that these texts need is here. */
export async function documentFonts(texts: string[], lang: string): Promise<void> {
  const missing = missingFonts(texts, lang, here);
  if (missing.length === 0) return;
  await Promise.all(missing.map(documentFontBytes));
  // One that has arrived may lack a character, and then the next one is needed too.
  return documentFonts(texts, lang);
}

/**
 * Fetches the fonts that these texts need while the person is still at work, and draws anew what is on the screen when
 * one arrives. Returns whether there are any still to come.
 */
export function useDocumentFonts(texts: string[], lang: string): boolean {
  const [, arrived] = useReducer((times: number) => times + 1, 0);
  const missing = missingFonts(texts, lang, here);
  useEffect(() => {
    const stops = missing.map((id) => keepAsking(() => documentFontBytes(id), arrived));
    return () => stops.forEach((stop) => stop());
  }, [missing.join()]);
  return missing.length > 0;
}

const [MARCK, CAVEAT] = ['Jackofsome Marck Script', 'Jackofsome Caveat'] as const;
export const SIGNATURE_FONTS = [MARCK, CAVEAT] as const;
export type SignatureFont = (typeof SIGNATURE_FONTS)[number];

const signatureUrls: Record<string, string> = { [MARCK]: marckUrl, [CAVEAT]: caveatUrl };
const loading = new Map<string, Promise<unknown>>();

/** What can be written in them, as far as names have it. A test holds this against the fonts, and the second has all that the first has. */
const WRITES: Record<SignatureFont, RegExp> = {
  [MARCK]: /^[ -#%-*,-;?-\]_a-{}¡«·»¿-ÖØ-öø-ıĳ-ŉŌ-žȘșЁ-ЌЎ-яё-ќўџҐґẀ-ẅỲỳ–—‘’“-„…]*$/,
  [CAVEAT]: /^[ -#%-*,-;?-\]_a-{}¡«·»¿-ÖØ-öø-žƏəʼȘ-țЀ-џҐґҒғҖ-ҥҨ-ӿẀ-ẅẸẹẼẽỊ-ọỤụỲỳỸỹ–—‘’“-„…]*$/,
};
/**
 * Letters that a font has only in another place, or in another form. Marck Script has the Romanian t with a comma below where
 * the one with a cedilla belongs. The large ß is so young that documents have long had the small one among capitals.
 */
const ELSEWHERE: Record<SignatureFont, Record<string, string>> = {
  [MARCK]: { Ț: 'Ţ', ț: 'ţ', ʼ: '’', Ĳ: 'IJ', ẞ: 'ß', ʻ: '‘' },
  [CAVEAT]: { ẞ: 'ß', ʻ: '‘' },
};

/** A name in the letters that this font has for it. One that lacks a letter would get that from another typeface. */
export const inLettersOf = (font: SignatureFont, name: string): string =>
  name.normalize().replace(/[ȚțʼĲẞʻ]/g, (letter) => ELSEWHERE[font][letter] ?? letter);

/** The fonts that have every letter of this name, or all of them if none has: then the device has to help out in each. */
export function fontsFor(name: string): readonly SignatureFont[] {
  const able = SIGNATURE_FONTS.filter((font) => WRITES[font].test(inLettersOf(font, name)));
  return able.length > 0 ? able : SIGNATURE_FONTS;
}

export function loadFont(family: string): Promise<unknown> {
  let promise = loading.get(family);
  if (!promise) {
    const face = new FontFace(family, `url(${JSON.stringify(signatureUrls[family])})`);
    document.fonts.add(face);
    loading.set(family, (promise = face.load()));
    promise.catch(() => loading.delete(family));
  }
  return promise;
}
