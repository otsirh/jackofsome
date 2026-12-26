/**
 * How light the color of a tool may be at most, to be read on a tint of itself. It is enough for every color on which white
 * can be read, as it has to be on the main button of a tool: accent.test.ts tries them.
 */
const LIGHTEST = 0.135;

/** From what is written in a color to the amount of light, and back. */
const toLight = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const fromLight = (light: number) => (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055);

/**
 * The color of a tool, `#rrggbb`, as the styles ask for it. A pressed button has a tint of it behind its word, on which a color
 * is harder to read than on white. There it is as dark as it takes, and one that is dark enough stays as it is.
 */
export function accentColors(accent: string) {
  const light = [1, 3, 5].map((start) => toLight(parseInt(accent.slice(start, start + 2), 16) / 255));
  const all = 0.2126 * light[0]! + 0.7152 * light[1]! + 0.0722 * light[2]!;
  if (all <= LIGHTEST) return { '--accent': accent, '--accent-pressed': accent };
  const darker = light.map((part) => Math.floor(fromLight((part * LIGHTEST) / all) * 255));
  return { '--accent': accent, '--accent-pressed': `#${darker.map((value) => value.toString(16).padStart(2, '0')).join('')}` };
}
