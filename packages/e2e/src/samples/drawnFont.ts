import { stream, type Stream } from './rawPdf.ts';

interface DrawnFont {
  /** From the dots of the pictures to font sizes. By itself a dot is as large as the font size, as TeX has it, and that is then about 0.12. */
  matrix?: string;
  /** What the letters are called in the file, if not by themselves. */
  nameOf?: (letter: string) => string;
}

/**
 * The objects of a font in which each letter is a little picture (Type 3), from number `first` on, which is the font itself.
 * Every letter is a frame, 50 dots wide and 70 high, and takes up 60. Those that go below the line do so by 20.
 */
export function drawnFont(letters: string, first: number, { matrix = '1 0 0 1 0 0', nameOf = (letter) => letter }: DrawnFont = {}): Record<number, string | Stream> {
  const all = [...new Set(letters)].sort();
  const [from, to] = [all[0]!, all.at(-1)!].map((letter) => letter.charCodeAt(0)) as [number, number];
  const widths = Array.from({ length: to - from + 1 }, (_, index) => (all.includes(String.fromCharCode(from + index)) ? 60 : 0));
  const pictures = all.map((letter, index): [number, Stream] => {
    const foot = /[gjpqy]/.test(letter) ? -20 : 0;
    return [first + 1 + index, stream(`60 0 5 ${foot} 55 ${foot + 70} d1 q 50 0 0 70 5 ${foot} cm BI /IM true /W 8 /H 8 /BPC 1 /D [1 0] /F /AHx ID FF818181818181FF> EI Q`)];
  });
  return {
    [first]: `<< /Type /Font /Subtype /Type3 /FontBBox [0 -20 60 70] /FontMatrix [${matrix}] /FirstChar ${from} /LastChar ${to} /Widths [${widths.join(' ')}]
/Encoding << /Differences [${all.map((letter) => `${letter.charCodeAt(0)} /${nameOf(letter)}`).join(' ')}] >>
/CharProcs << ${all.map((letter, index) => `/${nameOf(letter)} ${first + 1 + index} 0 R`).join(' ')} >> >>`,
    ...Object.fromEntries(pictures),
  };
}
