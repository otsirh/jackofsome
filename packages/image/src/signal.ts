import { stepFor } from './displayP3.ts';
import { isHdr, type Signal } from './sniff.ts';

/** One color of a picture, as libheif has it. Values of more than eight bits take two bytes each, and rows can be longer than they are wide. */
export interface Channel {
  data: Uint8Array;
  stride: number;
  bits_per_pixel: number;
}

/** Light is counted in sheets of white paper here. In a photo for HDR, one of them sends out so many cd/m² (BT.2408). */
const PAPER = 203;

/** How much light a value from 0 to 1 stands for. That of HLG is the light that fell into the camera, as a part of the most there can be. */
const LIGHT: Record<Signal['curve'], (value: number) => number> = {
  srgb: (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4),
  bt709: (value) => (value < 0.081 ? value / 4.5 : ((value + 0.099) / 1.099) ** (1 / 0.45)),
  pq: (value) => {
    const power = value ** (1 / 78.84375);
    return (10000 / PAPER) * (Math.max(0, power - 0.8359375) / (18.8515625 - 18.6875 * power)) ** (1 / 0.1593017578125);
  },
  hlg: (value) => (value <= 0.5 ? value ** 2 / 3 : (Math.exp((value - 0.55991073) / 0.17883277) + 0.28466892) / 12),
};

/** How bright each of the three colors is. */
const BRIGHT: Record<Signal['primaries'], [red: number, green: number, blue: number]> = {
  bt2020: [0.2627, 0.678, 0.0593],
  'display-p3': [0.228975, 0.691739, 0.079287],
  srgb: [0.212639, 0.715169, 0.072192],
};

/** How much of the red, green and blue of a file goes into the red that the browser gets, then into the green and the blue. */
type Shares = [number, number, number, number, number, number, number, number, number];
const SHARES: Record<'display-p3' | 'srgb', Record<Signal['primaries'], Shares>> = {
  'display-p3': {
    bt2020: [1.343578, -0.28218, -0.061399, -0.065297, 1.075788, -0.01049, 0.002822, -0.019598, 1.016777],
    'display-p3': [1, 0, 0, 0, 1, 0, 0, 0, 1],
    srgb: [0.822462, 0.177538, 0, 0.033194, 0.966806, 0, 0.017083, 0.072397, 0.91052],
  },
  srgb: {
    bt2020: [1.660491, -0.587641, -0.07285, -0.12455, 1.1329, -0.008349, -0.018151, -0.100579, 1.11873],
    'display-p3': [1.22494, -0.22494, 0, -0.042057, 1.042057, 0, -0.019638, -0.078636, 1.098274],
    srgb: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  },
};

/** Up to so much light a photo for HDR stays as it is. Everything brighter shares the room that is left up to white. */
const KNEE = 0.75;

/**
 * How bright something beyond the knee becomes, so that the strongest light in the photo is just white. It goes on from the
 * knee as steeply as it came, and further up, each doubling of the light gets about as many steps as the one before.
 */
function shoulder(strongest: number): (light: number) => number {
  const room = 1 - KNEE;
  const most = (strongest - KNEE) / room;
  // How much it bends. No formula gives that, so it is looked for between two limits.
  let [less, more] = [0, 32];
  for (let count = 0; count < 40; count++) {
    const bend = (less + more) / 2;
    if (Math.log(1 + bend * most) > bend) less = bend;
    else more = bend;
  }
  return (light) => KNEE + (room * Math.log(1 + (more * (light - KNEE)) / room)) / more;
}

/**
 * Fills a picture with what a camera wrote by such a signal, in the colors of a normal screen: those of Display P3, or of sRGB.
 * What is beyond the strongest of them becomes one of those.
 */
export function showSignal({ primaries, curve }: Signal, channels: Channel[], shown: ImageData, space: keyof typeof SHARES): void {
  const { width, height, data: pixels } = shown;
  const [red, green, blue, solid] = channels as [Channel, Channel, Channel, Channel?];
  const row = ({ data, stride, bits_per_pixel: bits }: Channel, y: number) =>
    bits > 8 ? new Uint16Array(data.buffer, data.byteOffset + y * stride, width) : data.subarray(y * stride, y * stride + width);

  // In tables, because a power for each of so many pixels would take longer than all the rest.
  const values = 2 ** red.bits_per_pixel;
  const light = Float64Array.from({ length: values }, (_, value) => LIGHT[curve](value / (values - 1)));
  const amounts = 2 ** 14;
  /** A screen makes the darker places of HLG darker still, and the camera counts on that (BT.2100). This is for one of 1000 cd/m². */
  const screen = Float64Array.from({ length: amounts + 1 }, (_, amount) => (1000 / PAPER) * (amount / amounts) ** 0.2);
  const [byRed, byGreen, byBlue] = BRIGHT[primaries];
  const onScreen = (r: number, g: number, b: number) => (curve === 'hlg' ? screen[((byRed * r + byGreen * g + byBlue * b) * amounts + 0.5) | 0]! : 1);

  const most = [red, green, blue].map((channel) => {
    let highest = 0;
    for (let y = 0; y < height; y++) {
      const line = row(channel, y);
      for (let x = 0; x < width; x++) if (line[x]! > highest) highest = line[x]!;
    }
    return light[highest]!;
  }) as [number, number, number];
  // No place is brighter than this, even where the most red is in one and the most blue in another.
  const strongest = Math.max(...most) * onScreen(...most);
  // Where nothing is brighter than paper, nothing has to make room.
  const knee = isHdr(curve) && strongest > 1 ? KNEE : Infinity;
  const bend = shoulder(strongest);

  const [rr, rg, rb, gr, gg, gb, br, bg, bb] = SHARES[space][primaries];
  for (let y = 0, at = 0; y < height; y++) {
    const [reds, greens, blues, solids] = [row(red, y), row(green, y), row(blue, y), solid && row(solid, y)];
    for (let x = 0; x < width; x++, at += 4) {
      const r = light[reds[x]!]!;
      const g = light[greens[x]!]!;
      const b = light[blues[x]!]!;
      let times = onScreen(r, g, b);
      const brightest = Math.max(r, g, b) * times;
      // All three by as much, so that no color turns into another.
      if (brightest > knee) times *= bend(brightest) / brightest;
      pixels[at] = stepFor(times * (rr * r + rg * g + rb * b));
      pixels[at + 1] = stepFor(times * (gr * r + gg * g + gb * b));
      pixels[at + 2] = stepFor(times * (br * r + bg * g + bb * b));
      pixels[at + 3] = solids ? solids[x]! >> (solid!.bits_per_pixel - 8) : 255;
    }
  }
}
