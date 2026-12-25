import arimoUrl from '@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf?url';
import caveatUrl from '@expo-google-fonts/caveat/400Regular/Caveat_400Regular.ttf?url';
import marckUrl from '@expo-google-fonts/marck-script/400Regular/MarckScript_400Regular.ttf?url';
import arabicUrl from '@expo-google-fonts/noto-sans-arabic/400Regular/NotoSansArabic_400Regular.ttf?url';
import devanagariUrl from '@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf?url';
import jpUrl from '@expo-google-fonts/noto-sans-jp/400Regular/NotoSansJP_400Regular.ttf?url';
import krUrl from '@expo-google-fonts/noto-sans-kr/400Regular/NotoSansKR_400Regular.ttf?url';
import scUrl from '@expo-google-fonts/noto-sans-sc/400Regular/NotoSansSC_400Regular.ttf?url';
import { FONT_RANGES, fontOrder, type FontId } from './engine/scripts.ts';

/** The fonts written into the PDF. The editor shows text in the same files. */
const documentUrls: Record<FontId, string> = {
  base: arimoUrl, arabic: arabicUrl, devanagari: devanagariUrl, sc: scUrl, jp: jpUrl, kr: krUrl,
};
const documentFamily = (id: FontId) => `Jackofsome document ${id}`;

/** For CSS: the same fonts, in the same order, as the export uses for this text. */
export const documentFontFamily = (text: string, lang: string): string =>
  [...fontOrder(text, lang).map((id) => `"${documentFamily(id)}"`), 'Arial', 'sans-serif'].join(', ');

const context = document.createElement('canvas').getContext('2d')!;

/** How wide a text is in this font family, at a font size of 1. */
export function textWidth(text: string, family: string): number {
  context.font = `100px ${family}`;
  return context.measureText(text).width / 100;
}

let registered = false;

/** The base font is fetched now; the browser fetches the others once a character needs them. */
export function registerDocumentFonts(): void {
  if (registered) return;
  registered = true;
  for (const [id, url] of Object.entries(documentUrls) as [FontId, string][]) {
    const unicodeRange = id === 'base' ? undefined : FONT_RANGES[id];
    const face = new FontFace(documentFamily(id), `url(${JSON.stringify(url)})`, unicodeRange ? { unicodeRange } : {});
    document.fonts.add(face);
    if (id === 'base') face.load().catch(() => {});
  }
}

export async function documentFontBytes(id: FontId): Promise<Uint8Array> {
  const response = await fetch(documentUrls[id]);
  if (!response.ok) throw new Error(`Font request failed: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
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
