import { fontsHere } from '../fonts.ts';

/*
 * The text in a field stands on the screen where it will stand in the file. But a browser does some things to it that no
 * style turns off, and each does others. So it is asked.
 */

let padding: number | undefined;

/** How many pixels the browser leaves empty on each side of a text in several lines. On older iPhones there are three. */
export function ownPadding(): number {
  if (padding === undefined) {
    const box = document.createElement('textarea');
    // Both letters have room on one line, unless some of it is taken.
    box.style.cssText = 'all: initial; position: absolute; box-sizing: border-box; width: 3.5ch; height: 0; overflow: hidden; font: 10px/10px monospace';
    box.value = 'a a';
    document.body.append(box);
    padding = box.scrollHeight > 15 ? 3 : 0;
    box.remove();
  }
  return padding;
}

const baselines = new Map<string, number>();

/** How many pixels below the top of a line its letters stand. It would follow from the font, but some browsers count in whole pixels. */
export function baselineOf(font: string): number {
  const key = `${fontsHere()} ${font}`;
  let baseline = baselines.get(key);
  if (baseline === undefined) {
    const line = document.createElement('div');
    line.style.cssText = `all: initial; position: absolute; font: ${font}`;
    // With nothing in it, it stands where the letters do.
    const mark = line.appendChild(document.createElement('span'));
    mark.style.display = 'inline-block';
    document.body.append(line);
    baseline = mark.getBoundingClientRect().bottom - line.getBoundingClientRect().top;
    line.remove();
    baselines.set(key, baseline);
  }
  return baseline;
}
