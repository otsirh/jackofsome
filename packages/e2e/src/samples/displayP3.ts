import { joinBytes, latin1, u16, u32 } from './bytes.ts';

const fixed = (value: number) => u32(Math.round(value * 65536));

/**
 * The colour profile that a phone puts in its photos: where the red, the green and the blue of Display P3 are,
 * and how bright each step is. Without it, a program takes the numbers for sRGB, and the colours come out duller.
 */
export function displayP3(): Uint8Array {
  const xyz = (x: number, y: number, z: number) => joinBytes(latin1('XYZ '), u32(0), fixed(x), fixed(y), fixed(z));
  const text = (words: string) => joinBytes(latin1('mluc'), u32(0), u32(1), u32(12), latin1('enUS'), u32(words.length * 2), u32(28), [...words].flatMap((letter) => u16(letter.charCodeAt(0))));
  // The curve is that of sRGB.
  const curve = joinBytes(latin1('para'), u32(0), u16(3), u16(0), ...[2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045].map(fixed));
  const tags: [string, Uint8Array][] = [
    ['desc', text('Display P3')], ['cprt', text('None')], ['wtpt', xyz(0.96419, 1, 0.82489)],
    ['rXYZ', xyz(0.51512, 0.2412, -0.00105)], ['gXYZ', xyz(0.29198, 0.69225, 0.04189)], ['bXYZ', xyz(0.1571, 0.06657, 0.78407)],
    ['rTRC', curve], ['gTRC', curve], ['bTRC', curve],
  ];
  const list: number[] = u32(tags.length);
  const contents: Uint8Array[] = [];
  let at = 128 + 4 + tags.length * 12;
  for (const [name, content] of tags) {
    const padded = joinBytes(content, new Array<number>((4 - (content.length % 4)) % 4).fill(0));
    list.push(...latin1(name), ...u32(at), ...u32(content.length));
    contents.push(padded);
    at += padded.length;
  }
  const heading = new Uint8Array(128);
  heading.set(u32(at), 0);
  heading.set(u32(0x04000000), 8);
  heading.set(latin1('mntrRGB XYZ '), 12);
  heading.set([...u16(2022), ...u16(1), ...u16(1)], 24);
  heading.set(latin1('acsp'), 36);
  heading.set([...fixed(0.9642), ...fixed(1), ...fixed(0.82491)], 68);
  return joinBytes(heading, list, ...contents);
}
