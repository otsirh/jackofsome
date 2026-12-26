import { freeCanvas, isSvg, readBytes, utf16Of } from '@jackofsome/kit';
import { ReadBackError } from './readback.ts';
import { drawCanvas, isBlank, safeSize, type Size } from './scale.ts';

/** A drawing (SVG) that no picture can be made of. `imageMessages` has a sentence for each of the reasons. */
export class DrawingError extends Error {
  constructor(readonly reason: 'cutOff' | 'mistake' | 'endless' | 'blank' | 'lacksPictures', options?: ErrorOptions) {
    super(reason, options);
  }
}

interface About {
  /** The drawing moves, and the picture does not. */
  moves: boolean;
  /** It shows pictures that are in other files, and those are not here. */
  lacksPictures: boolean;
}

const drawings = new WeakMap<ImageBitmap, About>();
/** What there is to know about a picture that was made of a drawing. Undefined for one that was not. */
export const aboutDrawing = (image: ImageBitmap) => drawings.get(image);

/**
 * The longer side of the picture that is made of a drawing. A page of paper comes out sharp with it, and so does a screen.
 * As small as many a logo says that it is, it could not be made larger any more.
 */
const SHARP = 2200;

/**
 * Opens a drawing (SVG), packed (`.svgz`) or not, as a picture with a longer side of at least `longest`. Null for a file of
 * any other kind.
 *
 * A drawing is a document that a stranger wrote, with scripts and addresses in it. The browser reads it into a document of
 * its own, which is on no page, and draws it as an image. In neither of the two does a script run, and nothing is fetched.
 */
export async function openSvg(file: Blob, longest = 0): Promise<ImageBitmap | null> {
  const text = await readSvg(file);
  if (text === null) return null;
  const root = parse(text);
  // As many as there is room for in the file are no reason to refuse it, and with some more a browser still finishes soon.
  if (countParts(root) > 200_000 + text.length / 4) throw new DrawingError('endless');
  const about = tidyUp(root);
  const canvas = await draw(root, resize(root, longest));
  try {
    if (showsNothing(canvas)) throw new DrawingError(about.lacksPictures ? 'lacksPictures' : 'blank');
    const image = await createImageBitmap(canvas);
    drawings.set(image, about);
    return image;
  } finally {
    freeCanvas(canvas);
  }
}

/** So much of a file tells a drawing from anything else. Its first tag comes after a few remarks, if not at once. */
const BEGINNING = 2 ** 16;
/** How much is unpacked. A small file can hold a thousand times as many letters as it has itself, and no memory has room for them. */
const MOST = 2 ** 26;

/** The text of a drawing. Null for a file of any other kind. */
async function readSvg(file: Blob): Promise<string | null> {
  const start = await readBytes(file, BEGINNING);
  if (start[0] === 0x1f && start[1] === 0x8b) {
    const text = await unpack(file);
    if (!isSvg(text.slice(0, BEGINNING))) return null;
    if (text.length < MOST) return text;
    throw new DrawingError('endless');
  }
  if (!isSvg(new TextDecoder(utf16Of(start)).decode(start))) return null;
  // One that says it is in UTF-16, and that in plain letters, was saved anew by a program that paid no heed to it.
  const named = /^<\?xml[^>]*\sencoding\s*=\s*["'](?!utf-16)([\w.:-]+)/i.exec(String.fromCharCode(...start.subarray(0, 200)))?.[1];
  try {
    return new TextDecoder(utf16Of(start) ?? named, { fatal: true }).decode(await readBytes(file));
  } catch (error) {
    throw new DrawingError('mistake', { cause: error });
  }
}

/** The text that is packed in a file, up to `MOST`. */
async function unpack(file: Blob): Promise<string> {
  const reader = file.stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  while (text.length < MOST) {
    // Where the rest of the file is missing it ends with an error, and that is found out from the text.
    const { value } = await reader.read().catch(() => ({ value: undefined }));
    if (value === undefined) break;
    text += value;
  }
  return text;
}

const SVG = 'http://www.w3.org/2000/svg';
const XLINK = 'http://www.w3.org/1999/xlink';

function parse(text: string): SVGSVGElement {
  // In a web page these go without saying. A drawing that was copied out of one lacks them, and no browser shows it then.
  const whole = text.trimStart().replaceAll('&nbsp;', '&#160;').replace(/<svg(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*/, (tag) => {
    const lacking = Object.entries({ xmlns: SVG, 'xmlns:xlink': XLINK }).filter(([name]) => !new RegExp(`\\s${name}\\s*=`).test(tag));
    return `<svg${lacking.map(([name, value]) => ` ${name}="${value}"`).join('')}${tag.slice(4)}`;
  });
  const root: Element = new DOMParser().parseFromString(whole, 'image/svg+xml').documentElement;
  if (root instanceof SVGSVGElement) return root;
  throw new DrawingError(/<\/([\w.-]+:)?svg\s*>/.test(text) ? 'mistake' : 'cutOff');
}

/** What a browser may draw anew each time, where one of them is in another one. */
const REPEATED = 'pattern, mask, clipPath, marker';
/** How a part asks for them, and whether that goes on to all that is in the part, and to each corner of its lines. */
const ASKED_BY = { mask: false, 'clip-path': false, fill: true, stroke: true, 'marker-start': true, 'marker-mid': true, 'marker-end': true };

/**
 * The parts of a drawing, with all that is drawn again and again by `<use>`, or by patterns, masks and markers in one another.
 * Ten lines can ask for ten of ten of ten, and so on, up to more than there are atoms, and a browser that has begun with that
 * never comes back. That a thousand areas of a map have the same pattern is not counted: this is quick.
 */
function countParts(root: Element): number {
  const named = (address = '') => root.ownerDocument.getElementById(address.trim().slice(1));
  const endless = { all: Infinity, places: Infinity };
  const [outside, inside] = [new Map<Element, typeof endless>(), new Map<Element, typeof endless>()];
  const count = (part: Element, isInOther = false, depth = 0): typeof endless => {
    const isRepeated = isInOther || part.matches(REPEATED);
    const known = isRepeated ? inside : outside;
    const before = known.get(part);
    if (before) return before;
    // Whoever asks for it before it is counted is inside of it, and that has no end. A thousand deep nobody goes but to do harm.
    known.set(part, endless);
    if (depth > 1000) return endless;
    const sum = { all: 1, places: 1 + (part.getAttribute('d') ?? part.getAttribute('points') ?? '').length / 8 };
    const used = part instanceof SVGUseElement && named(part.href.baseVal);
    for (const child of used ? [...part.childNodes, used] : part.childNodes) {
      // They take time as well, and a short name (`<!ENTITY>`) can stand for a great many.
      const letters = { all: (child.nodeValue?.length ?? 0) / 64, places: 0 };
      const { all, places } = child instanceof Element ? count(child, isRepeated, depth + 1) : letters;
      sum.all += all;
      sum.places += places;
    }
    for (const [name, goesOn] of isRepeated ? Object.entries(ASKED_BY) : []) {
      const style = (part as SVGElement).style?.getPropertyValue(name) || part.getAttribute(name);
      const other = named(/^\s*url\(\s*["']?(#[^"')]+)/.exec(style ?? '')?.[1]);
      // Unlike with `<use>`, a browser leaves out what is inside of itself.
      if (other?.matches(REPEATED) && known.get(other) !== endless) sum.all += count(other, true, depth + 1).all * (goesOn ? sum.places : 1);
    }
    known.set(part, sum);
    return sum;
  };
  return count(root).all;
}

/** Takes out of a drawing what would make its picture depend on where it is opened, and tells what else there is to know. */
function tidyUp(root: Element): About {
  const about = { moves: root.querySelector('animate, animateMotion, animateTransform, set') !== null, lacksPictures: false };
  for (const sheet of root.querySelectorAll('style')) {
    // As by day, on a dark screen too: the picture goes anywhere, and mostly on white.
    let css = sheet.textContent
      .replace(/prefers-color-scheme\s*:\s*dark/gi, 'max-width:0')
      .replace(/prefers-color-scheme\s*:\s*light/gi, 'min-width:0');
    if (/@[\w-]*keyframes/i.test(css)) {
      about.moves = true;
      // Much of what moves is not to be seen at first. After a while it is, but not at a full second, when it may begin anew.
      css += '*,*::before,*::after{animation-delay:-123.4s!important}';
    }
    sheet.textContent = css;
  }
  for (const part of root.querySelectorAll('image, feImage, img, use')) {
    const address = part.getAttribute('src') ?? part.getAttribute('href') ?? part.getAttributeNS(XLINK, 'href') ?? '';
    if (/^\s*(#|data:|$)/i.test(address)) continue;
    // An image gets nothing out of another file, and in its place some browsers show a torn picture.
    part.remove();
    about.lacksPictures = true;
  }
  return about;
}

/** The place that the drawing had on a web page may still be written on it. It would move it out of the picture, or shrink it. */
const ALONE = 'display:block!important;position:static!important;max-width:none!important;max-height:none!important;'
  + 'margin:0!important;border:0!important;padding:0!important;color-scheme:only light!important';

/** Makes a drawing as large as its picture is to be, and tells how large that is. */
function resize(root: SVGSVGElement, longest: number): Size {
  const { width, height } = sizeOf(root);
  const side = Math.max(width, height);
  const scaled = Math.max(SHARP, longest, side);
  // Divided first: `width * (scaled / side)` is at times a hair less than a whole number, and 2999 pixels instead of 3000.
  const size = safeSize({ width: Math.round((width / side) * scaled), height: Math.round((height / side) * scaled) });
  const view = viewOf(root) ?? { width, height };
  if (!viewOf(root)) root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  // A picture has whole pixels, and so not quite the shape of the drawing. That would leave a line to see through at an edge.
  if (Math.abs((width * view.height) / (height * view.width) - 1) < 0.01) root.setAttribute('preserveAspectRatio', 'none');
  root.setAttribute('width', String(size.width));
  root.setAttribute('height', String(size.height));
  root.style.cssText += `;width:${size.width}px!important;height:${size.height}px!important;${ALONE}`;
  return size;
}

/** How large a drawing is meant to be. If its file does not say so, it is 300 by 150, as in every browser. */
function sizeOf(root: SVGSVGElement): Size {
  const [width, height] = [pixelsOf(root.width), pixelsOf(root.height)];
  const shape = viewOf(root) ?? { width: 300, height: 150 };
  if (!width && !height) return shape;
  return { width: width || (height * shape.width) / shape.height, height: height || (width * shape.height) / shape.width };
}

/** 0 for a length that is not there, and for a percentage or a multiple of the letters around it: these say nothing here. */
function pixelsOf({ baseVal }: SVGAnimatedLength): number {
  const { unitType } = baseVal;
  const isKnown = unitType === SVGLength.SVG_LENGTHTYPE_NUMBER || unitType >= SVGLength.SVG_LENGTHTYPE_PX;
  return isKnown ? Math.max(0, baseVal.value) : 0;
}

function viewOf(root: SVGSVGElement): Size | null {
  const view = root.viewBox.baseVal;
  return view && view.width > 0 && view.height > 0 ? { width: view.width, height: view.height } : null;
}

async function draw(root: Element, size: Size): Promise<HTMLCanvasElement> {
  const text = new XMLSerializer().serializeToString(root);
  // With a web page on it, Chrome and Safari do not let anybody read a canvas any more, and nothing could be saved. They
  // do if the drawing is not in a file, but all of it in its address.
  const address = /foreignObject|data:image\/svg/i.test(text) ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`
    : URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    // `decode()` does not wait for the pictures in a drawing in Firefox.
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new DrawingError('mistake'));
      image.src = address;
    });
    return drawCanvas(size, (context) => context.drawImage(image, 0, 0, size.width, size.height));
  } finally {
    URL.revokeObjectURL(address);
  }
}

/** This also finds out whether the page may read the canvas. Later, all that the person has done with the picture would be lost. */
function showsNothing(canvas: HTMLCanvasElement): boolean {
  try {
    return isBlank(canvas.getContext('2d')!);
  } catch (error) {
    // The browser gives out no pixels as they are, not only not these. The tools say so when it matters.
    if (error instanceof ReadBackError) return false;
    throw error;
  }
}
