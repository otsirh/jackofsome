import arimoUrl from '@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf?url';
import caveatUrl from '@expo-google-fonts/caveat/400Regular/Caveat_400Regular.ttf?url';
import marckUrl from '@expo-google-fonts/marck-script/400Regular/MarckScript_400Regular.ttf?url';

/** The font written into the PDF. The editor shows text in the same file. */
export const DOCUMENT_FONT = 'Handy Arimo';
export const SIGNATURE_FONTS = ['Handy Marck Script', 'Handy Caveat'] as const;

const urls: Record<string, string> = {
  [DOCUMENT_FONT]: arimoUrl,
  [SIGNATURE_FONTS[0]]: marckUrl,
  [SIGNATURE_FONTS[1]]: caveatUrl,
};
const loading = new Map<string, Promise<unknown>>();

export function loadFont(family: string): Promise<unknown> {
  let promise = loading.get(family);
  if (!promise) {
    const face = new FontFace(family, `url(${JSON.stringify(urls[family])})`);
    document.fonts.add(face);
    loading.set(family, (promise = face.load()));
    promise.catch(() => loading.delete(family));
  }
  return promise;
}

export async function documentFontBytes(): Promise<Uint8Array> {
  const response = await fetch(arimoUrl);
  if (!response.ok) throw new Error(`Font request failed: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
