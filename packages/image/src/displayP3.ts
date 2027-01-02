/** How much light each of the 256 steps of a color stands for. Display P3 and sRGB go by the same curve. */
const LIGHT = Float64Array.from({ length: 256 }, (_, step) => {
  const value = step / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
});
/** And back again. So many that no two steps share one, not even where it is darkest. */
const AMOUNTS = 2 ** 14;
const STEP = Uint8ClampedArray.from({ length: AMOUNTS + 1 }, (_, amount) => {
  const light = amount / AMOUNTS;
  return 255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055);
});
/** Without the functions of `Math`, which take longer: a photo has up to a hundred million of these. */
export const stepFor = (light: number) => STEP[light <= 0 ? 0 : light >= 1 ? AMOUNTS : (light * AMOUNTS + 0.5) | 0]!;

/**
 * Turns pixels in Display P3, four bytes each, into the same colors in sRGB, as a browser does it. What is beyond the
 * strongest colors of sRGB becomes one of those.
 */
export function toSrgb(pixels: Uint8ClampedArray): void {
  for (let at = 0; at < pixels.length; at += 4) {
    const [red, green, blue] = [LIGHT[pixels[at]!]!, LIGHT[pixels[at + 1]!]!, LIGHT[pixels[at + 2]!]!];
    pixels[at] = stepFor(1.2249401763 * red - 0.2249401763 * green);
    pixels[at + 1] = stepFor(1.0420569547 * green - 0.0420569547 * red);
    pixels[at + 2] = stepFor(1.0982736001 * blue - 0.0196375546 * red - 0.0786360456 * green);
  }
}
