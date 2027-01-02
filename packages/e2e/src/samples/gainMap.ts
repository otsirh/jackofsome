import { joinBytes, u16, u32 } from './bytes.ts';

/**
 * What a photo from a phone says of the second picture in it, its gain map (ISO 21496-1): how the numbers there are meant.
 * Black stands for a place that is as bright on any screen, and white for one that gets four times as much light where there
 * is a screen for it (HDR).
 */
export function aboutGainMap(): Uint8Array {
  const fraction = (value: number) => [...u32(value), ...u32(1)];
  return joinBytes(
    u16(0), u16(0),
    // One number for all three colours, and these are the ones of the photo.
    [0x40],
    // How often the light can be doubled: on the screen that the photo itself is for, and on the one that the map is for.
    fraction(0), fraction(2),
    // The same for black and for white, then the curve between them, and what is added before and after.
    fraction(0), fraction(2), fraction(1), fraction(0), fraction(0),
  );
}
