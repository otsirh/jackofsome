import arimoUrl from '@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf?url';
import caveatUrl from '@expo-google-fonts/caveat/400Regular/Caveat_400Regular.ttf?url';
import marckUrl from '@expo-google-fonts/marck-script/400Regular/MarckScript_400Regular.ttf?url';
import arabicUrl from '@expo-google-fonts/noto-sans-arabic/400Regular/NotoSansArabic_400Regular.ttf?url';
import devanagariUrl from '@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf?url';
import jpUrl from '@expo-google-fonts/noto-sans-jp/400Regular/NotoSansJP_400Regular.ttf?url';
import krUrl from '@expo-google-fonts/noto-sans-kr/400Regular/NotoSansKR_400Regular.ttf?url';
import scUrl from '@expo-google-fonts/noto-sans-sc/400Regular/NotoSansSC_400Regular.ttf?url';
import { keepAsking, loadOnce, rememberBlocks, type TextBlock } from '@jackofsome/kit';
import { useEffect, useReducer } from 'react';
import { linesOnPage, type Size } from './editor/place.ts';
import { marksFont } from './engine/marks.ts';
import { missingFonts } from './engine/needed.ts';
import { FONT_RANGES, fontOrder, type DrawingFontId, type FontId } from './engine/scripts.ts';
import { fitText, type Fit } from './engine/text.ts';
import { charactersOf } from './engine/truetype.ts';
import type { TextItem, TextWidget } from './engine/types.ts';

/** The fonts written into the PDF. The editor shows text in the same files. */
const documentUrls: Record<FontId, string> = {
  base: arimoUrl, arabic: arabicUrl, devanagari: devanagariUrl, sc: scUrl, jp: jpUrl, kr: krUrl,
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

/** The document fonts that have arrived, each with the characters it has. */
const here = new Map<FontId, ReadonlySet<number>>();
/** Those that have not come once, or have come as something else. */
const doubtful = new Set<FontId>();

/** How many have arrived. What was measured before that has to be measured again. */
export const fontsHere = (): number => here.size;

/** How a text goes into a field of the form, in the fonts that are here. */
export function fitField(widget: TextWidget, text: string, lang: string): Fit {
  const family = documentFontFamily(text, lang);
  return fitText(widget, text, (line) => textWidth(line, family));
}

const known = rememberBlocks();

/** A text in the lines that it has on a page of this size, in the fonts that are here. */
export function textBlock(item: TextItem, page: Size, lang: string): TextBlock {
  return known([item.size, item.room, page.width, page.height, lang, fontsHere(), item.text].join(' '), () => {
    const family = documentFontFamily(item.text, lang);
    return linesOnPage(item, page, (line, size) => textWidth(line, family) * size);
  });
}

function show(id: DrawingFontId, bytes: Uint8Array<ArrayBuffer>): void {
  const face = new FontFace(documentFamily(id), bytes, id === 'base' ? {} : { unicodeRange: FONT_RANGES[id] });
  // Some browsers are set to take no fonts from pages. The text on the screen is then in another one, and the file is right.
  face.loaded.catch(() => {});
  document.fonts.add(face);
}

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
    // The font of signs is not fetched, so it comes along with the one that every file needs.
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

export const SIGNATURE_FONTS = ['Jackofsome Marck Script', 'Jackofsome Caveat'] as const;

const signatureUrls: Record<string, string> = { [SIGNATURE_FONTS[0]]: marckUrl, [SIGNATURE_FONTS[1]]: caveatUrl };
const loading = new Map<string, Promise<unknown>>();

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
