import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { FontId } from '../src/engine/scripts.ts';

const require = createRequire(import.meta.url);
const noto = (name: string, folder = name.toLowerCase()) => `noto-sans-${folder}/400Regular/NotoSans${name}_400Regular.ttf`;

/** The files of the fonts that a PDF is written with. In a browser, `src/fonts.ts` has their addresses. */
export const FONT_FILES: Record<FontId, string> = {
  base: 'arimo/400Regular/Arimo_400Regular.ttf',
  arabic: noto('Arabic'),
  devanagari: noto('Devanagari'),
  bengali: noto('Bengali'),
  gurmukhi: noto('Gurmukhi'),
  gujarati: noto('Gujarati'),
  tamil: noto('Tamil'),
  telugu: noto('Telugu'),
  kannada: noto('Kannada'),
  malayalam: noto('Malayalam'),
  sinhala: noto('Sinhala'),
  thai: noto('Thai'),
  lao: noto('Lao'),
  khmer: noto('Khmer'),
  georgian: noto('Georgian'),
  armenian: noto('Armenian'),
  ethiopic: noto('Ethiopic'),
  symbols: noto('Symbols'),
  symbols2: noto('Symbols2', 'symbols-2'),
  math: noto('Math'),
  sc: noto('SC'),
  jp: noto('JP'),
  kr: noto('KR'),
};

export const fontBytes = (id: FontId): Uint8Array => new Uint8Array(readFileSync(require.resolve(`@expo-google-fonts/${FONT_FILES[id]}`)));
/** The same, as `exportPdf` and `TextWriter` ask for it. */
export const loadFont = async (id: FontId): Promise<Uint8Array> => fontBytes(id);
