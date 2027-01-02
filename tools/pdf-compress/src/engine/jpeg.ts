import { bareJpeg, DATA, isFrame, segments } from '@jackofsome/image/jpeg';

export interface JpegInfo {
  width: number;
  height: number;
  /** One for grey, three for colour, four for the inks of a press. */
  components: number;
}

/** Baseline, extended and progressive: the three ways of storing a picture that every browser reads. */
const READABLE = [0xc0, 0xc1, 0xc2];

/**
 * Null for anything but a JPEG of eight bits a sample, stored in a way that browsers read and that says one thing of its colours. Whether all of its data
 * is there is not looked at.
 */
export function readJpeg(bytes: Uint8Array): JpegInfo | null {
  const reads = (at: number, text: string) => [...text].every((letter, index) => bytes[at + index] === letter.charCodeAt(0));
  let info: JpegInfo | null = null;
  let [isJfif, hasLetters] = [false, false];
  let adobe: number | undefined;
  for (const { marker, from, to } of segments(bytes)) {
    if (marker === DATA) {
      // By JFIF's mark the parts are brightness and two differences. By Adobe's they may be red, green and blue as they are, and without it by their names.
      // With both, a browser goes by the first and pdf.js by the second, and the new picture would have other colours than the old one.
      const isApart = adobe === undefined ? hasLetters : adobe === 0;
      return info?.components === 3 && isJfif && isApart ? null : info;
    }
    if (marker === 0xe0 && reads(from + 4, 'JFIF\0')) isJfif = true;
    if (marker === 0xee && reads(from + 4, 'Adobe')) adobe = bytes[from + 15];
    if (!isFrame(marker)) continue;
    if (!READABLE.includes(marker) || to - from < 10 || bytes[from + 4] !== 8) return null;
    hasLetters = [...'RGB'].every((letter, part) => reads(from + 10 + part * 3, letter));
    info = {
      height: (bytes[from + 5]! << 8) | bytes[from + 6]!,
      width: (bytes[from + 7]! << 8) | bytes[from + 8]!,
      components: bytes[from + 9]!,
    };
  }
  return null;
}

/**
 * The same picture without the notes that travel with it. A PDF reader ignores them, but a
 * browser does not: it turns the picture the way the camera was held and recalculates its
 * colours from the profile, and what comes out is no longer what the PDF describes.
 * What cannot be followed as a JPEG comes back as it is.
 */
export const withoutNotes = (bytes: Uint8Array): Uint8Array => bareJpeg(bytes) ?? bytes;
