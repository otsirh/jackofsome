import { DATA, isFrame, segments } from '@jackofsome/image/jpeg';

export interface JpegInfo {
  width: number;
  height: number;
  /** One for grey, three for colour, four for the inks of a press. */
  components: number;
}

/** Baseline, extended and progressive: the three ways of storing a picture that every browser reads. */
const READABLE = [0xc0, 0xc1, 0xc2];
/**
 * Notes from the camera and from programs, a colour profile, a comment. The two left out of this
 * are read with the picture itself: JFIF, and Adobe's note on how the colours are stored.
 */
const isNote = (marker: number) => (marker >= 0xe1 && marker <= 0xed) || marker === 0xef || marker === 0xfe;

/** Null for anything but a JPEG of eight bits a sample, stored in a way that browsers read. Whether all of its data is there is not looked at. */
export function readJpeg(bytes: Uint8Array): JpegInfo | null {
  let info: JpegInfo | null = null;
  for (const { marker, from, to } of segments(bytes)) {
    if (marker === DATA) return info;
    if (!isFrame(marker)) continue;
    if (!READABLE.includes(marker) || to - from < 10 || bytes[from + 4] !== 8) return null;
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
 */
export function withoutNotes(bytes: Uint8Array): Uint8Array {
  const kept = [bytes.subarray(0, 2)];
  for (const { marker, from, to } of segments(bytes)) {
    if (marker === DATA) {
      kept.push(bytes.subarray(from));
      const whole = new Uint8Array(kept.reduce((sum, part) => sum + part.length, 0));
      let at = 0;
      for (const part of kept) {
        whole.set(part, at);
        at += part.length;
      }
      return whole;
    }
    if (!isNote(marker)) kept.push(bytes.subarray(from, to));
  }
  return bytes; // Not a JPEG that can be followed to its data: left as it came.
}
