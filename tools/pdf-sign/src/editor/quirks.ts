import type { ExactLetters } from '@jackofsome/kit';
import { BASELINE, LINE_HEIGHT } from '../engine/text.ts';
import { fontsHere } from '../fonts.ts';

/*
 * The text in a field stands on the screen where it will stand in the file. But a browser does some things to it that no
 * style turns off, and each does others. So it is asked.
 */

const baselines = new Map<string, number>();
let line: { box: HTMLElement; mark: HTMLElement } | undefined;

/**
 * An empty line out of sight, to try things on. It stays there, in a room of its own: a form can have thousands of fields,
 * and a browser would look at the place of each again whenever something comes to them or goes away.
 */
function makeLine(): NonNullable<typeof line> {
  const room = document.createElement('div');
  room.style.cssText = 'position: fixed; top: 0; left: 0; width: 0; height: 0; overflow: hidden; contain: strict; visibility: hidden';
  const box = room.appendChild(document.createElement('div'));
  // The way the letters are drawn belongs to it, as the fields have it. Where Chromium puts letters at parts of a pixel, it can
  // stand them a whole one higher on Linux and on Android.
  box.style.cssText = 'all: initial; position: absolute; text-rendering: geometricPrecision';
  // With nothing in it, it stands where the letters do.
  const mark = box.appendChild(document.createElement('span'));
  mark.style.display = 'inline-block';
  document.body.append(room);
  return { box, mark };
}

/** How many pixels below the top of a line its letters stand. It would follow from the font, but some browsers count in whole pixels. */
export function baselineOf(font: string): number {
  const key = `${fontsHere()} ${font}`;
  let baseline = baselines.get(key);
  if (baseline === undefined) {
    const { box, mark } = (line ??= makeLine());
    box.style.font = font;
    baseline = mark.getBoundingClientRect().bottom - box.getBoundingClientRect().top;
    baselines.set(key, baseline);
  }
  return baseline;
}

/**
 * How many pixels further down a text on a page stands in the file than the browser puts it. `size` is how large its
 * letters should be on the screen, and `asked` what `useExactLetters()` makes of that.
 */
export const lowerInFile = (size: number, asked: ExactLetters, fontFamily: string): number =>
  BASELINE * size - baselineOf(`${asked.fontSize}px/${LINE_HEIGHT} ${fontFamily}`) / asked.larger;
