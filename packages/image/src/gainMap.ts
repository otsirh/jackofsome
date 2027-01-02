import { segments } from './jpeg.ts';
import { boxes, child } from './sniff.ts';

/** How Apple calls the second picture, since the iPhone 12. */
const APPLES_MAP = 'urn:com:apple:photo:2020:aux:hdrgainmap\0';

/**
 * Hides the gain map of a photo in these bytes, and says whether there was one.
 *
 * Phones put a second picture into their photos that says how much brighter than white each place may get on a screen for
 * HDR. What is wanted here is the photo itself, as it is seen on every other screen. Safari gives a page that asks for the
 * pixels just that. But the WebKit of Playwright 1.65 puts the map on top: what is bright loses all that was in it, and the
 * colours of an iPhone turn pale. A Safari to come might do the same.
 *
 * It only looks for the map where the file says that there is one, so a letter of that is changed, or the list of the
 * pictures in a JPEG is emptied. All else stays in its place, because these files say by numbers where everything is.
 */
export function hideGainMap(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const says = (at: number, text: string) => [...text].every((letter, index) => bytes[at + index] === letter.charCodeAt(0));
  let isFound = false;
  for (const { marker, from, to } of segments(bytes)) {
    if (marker !== 0xe2 || !says(from + 4, 'MPF\0')) continue;
    bytes.fill(0, from + 4, to);
    isFound = true;
  }

  const meta = child(view, { type: '', from: 0, to: bytes.length }, 'meta');
  const hide = (at: number) => {
    bytes[at]! ^= 1;
    isFound = true;
  };
  // What a photo and its map make together is an item of its own, by the standard. It goes by its type, which comes after its number.
  const items = child(view, meta, 'iinf', 4);
  for (const { type, from } of items ? boxes(view, items.from + (bytes[items.from] === 0 ? 6 : 8), items.to) : []) {
    const at = from + (bytes[from] === 2 ? 8 : 10);
    if (type === 'infe' && says(at, 'tmap')) hide(at + 3);
  }
  const properties = child(view, child(view, meta, 'iprp', 4), 'ipco');
  for (const { type, from } of properties ? boxes(view, properties.from, properties.to) : []) {
    // The name comes after a version.
    if (type === 'auxC' && says(from + 4, APPLES_MAP)) hide(from + 4);
  }
  return isFound;
}
