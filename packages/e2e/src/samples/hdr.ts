import { u16 } from './bytes.ts';

/**
 * Light as cameras write it for HDR (BT.2100). White paper sends out 203 cd/m² there, and a lamp or the sun on water 1000
 * and more. The curve of sRGB ends at white, so there are two others: PQ, which Canon uses, and HLG, from Sony and Nikon.
 */
export type Hdr = 'pq' | 'hlg';

/** The numbers that the video standards have for the colours that it is in, for the curve, and for how brightness and colour are told apart. */
export const hdrNumbers = (curve: Hdr, isP3: boolean) => [isP3 ? 12 : 9, curve === 'pq' ? 16 : 18, 9];
export const aboutColors = (numbers: number[]) => [...numbers.flatMap(u16), 0x80];

/** How much of the red, green and blue of BT.2020 makes up each of those of sRGB. */
const TO_2020 = [[0.627404, 0.329283, 0.043313], [0.069097, 0.91954, 0.011362], [0.016391, 0.088013, 0.895595]];
/** How bright each of the three is, in BT.2020 and in Display P3. */
const BRIGHT = [0.2627, 0.678, 0.0593];
const BRIGHT_P3 = [0.228975, 0.691739, 0.079287];

const sum = (values: number[], shares: number[]) => values.reduce((all, value, index) => all + value * shares[index]!, 0);
const toLight = (step: number) => (step / 255 <= 0.04045 ? step / 255 / 12.92 : ((step / 255 + 0.055) / 1.055) ** 2.4);

const PQ = ([red, green, blue]: number[]) => [red, green, blue].map((light) => {
  const power = (Math.max(0, light!) / 10000) ** 0.1593017578125;
  return ((0.8359375 + 18.8515625 * power) / (1 + 18.6875 * power)) ** 78.84375;
});

/** HLG says what light fell into the camera. A screen of 1000 cd/m² makes the dark places darker still, by how bright they are, so that is undone first. */
const hlg = (shares: number[]) => (colors: number[]) => {
  const bright = Math.max(1e-9, sum(colors, shares) / 1000);
  return colors.map((light) => {
    const fell = Math.max(0, light / 1000) * bright ** (1 / 1.2 - 1);
    return fell <= 1 / 12 ? Math.sqrt(3 * fell) : 0.17883277 * Math.log(12 * fell - 0.28466892) + 0.55991073;
  });
};

/**
 * From four bytes for each pixel, in sRGB or in Display P3, to as many numbers of ten bits. `times` says how many times as
 * bright a place is as its colour alone, and the last of the four, how solid it is, is left as it was.
 */
export function toHdr(pixels: Uint8Array, curve: Hdr, isP3: boolean, times: (pixel: number) => number): Uint16Array {
  const shares = isP3 ? BRIGHT_P3 : BRIGHT;
  const write = curve === 'pq' ? PQ : hlg(shares);
  const signal = new Uint16Array(pixels.length);
  for (let at = 0; at < pixels.length; at += 4) {
    const light = [0, 1, 2].map((channel) => 203 * times(at / 4) * toLight(pixels[at + channel]!));
    write(isP3 ? light : TO_2020.map((row) => sum(light, row))).forEach((value, channel) => (signal[at + channel] = Math.round(1023 * Math.min(1, value))));
    signal[at + 3] = pixels[at + 3]!;
  }
  return signal;
}
