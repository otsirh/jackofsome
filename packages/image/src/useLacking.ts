import { setApart, useLang, useMessages } from '@jackofsome/kit';
import { imageMessages } from './messages.ts';
import type { Lacks } from './svg.ts';

/** Says what does not look as it was meant in pictures that were made of drawings (SVG), and what helps, for `<Sentence>`. */
export function useLacking(): (...drawings: (Lacks | null | undefined)[]) => string[] {
  const lang = useLang();
  const t = useMessages(imageMessages);
  return (...drawings) => {
    // Nobody reads more names than these.
    const fonts = [...new Set(drawings.flatMap((lacks) => lacks?.fonts ?? []))].slice(0, 5);
    return [
      ...(drawings.some((lacks) => lacks?.pictures) ? [t.lacksPictures] : []),
      ...(fonts.length > 0 ? [t.lacksFonts(new Intl.ListFormat(lang).format(fonts.map(setApart)), fonts.length)] : []),
    ];
  };
}
