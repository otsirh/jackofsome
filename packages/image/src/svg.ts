import { freeCanvas, isSvg, readBytes, utf16Of, wholeBlob } from '@jackofsome/kit';
import { HAIR, ReadBackError } from './readback.ts';
import { drawCanvas, fitWithin, isBlank, readPixels, safeSize, type Size } from './scale.ts';
import { fontsAskedIn } from './svgFonts.ts';

/** A drawing (SVG) that no picture can be made of. `imageMessages` has a sentence for each of the reasons. */
export class DrawingError extends Error {
  constructor(readonly reason: 'cutOff' | 'mistake' | 'endless' | 'blank' | 'lacksPictures', options?: ErrorOptions) {
    super(reason, options);
  }
}

/** What is not in the picture of a drawing as it was meant. */
export interface Lacks {
  /** The drawing shows pictures that are in other files, and those are not here. */
  pictures: boolean;
  /** Its letters ask for these fonts, and the browser does not have them. */
  fonts: string[];
}

interface About {
  /** The drawing moves, and the picture does not. */
  moves: boolean;
  lacks: Lacks;
}

const drawings = new WeakMap<ImageBitmap, About>();
/** What there is to know about a picture that was made of a drawing. Undefined for one that was not. */
export const aboutDrawing = (image: ImageBitmap) => drawings.get(image);

/**
 * The longer side of the picture that is made of a drawing. A page of paper comes out sharp with it, and so does a screen.
 * As small as many a logo says that it is, it could not be made larger any more.
 */
const SHARP = 2200;

/** A drawing that does not say how large it is fills the window that it is opened in. This stands for one. */
const WINDOW = 1100;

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
  if (lengthInFull(text) > MOST) throw new DrawingError('endless');
  const { text: short, pieces } = shorten(complete(text));
  const root = parse(short);
  // As many as there is room for in the file are no reason to refuse it, and with some more a browser still finishes soon.
  if (countParts(root) > 200_000 + text.length / 4) throw new DrawingError('endless');
  const about = tidyUp(root);
  // Good to know, but if it cannot be found out, that is no reason not to show the drawing.
  about.lacks.fonts = await lackingFonts(root).catch(() => []);
  const canvas = await draw(root, pieces, resize(root, longest));
  try {
    if (showsNothing(canvas)) throw new DrawingError(about.lacks.pictures ? 'lacksPictures' : 'blank');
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

/** Puts in what a drawing lacks that was copied out of a web page, where it goes without saying. No browser shows it like that. */
function complete(text: string): string {
  return text.trimStart().replaceAll('&nbsp;', '&#160;').replace(/<svg(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*/, (tag) => {
    const lacking = Object.entries({ xmlns: SVG, 'xmlns:xlink': XLINK }).filter(([name]) => !new RegExp(`\\s${name}\\s*=`).test(tag));
    // draw.io keeps its own file in the first tag. That is megabytes at times, and nothing of it is to be seen.
    const rest = tag.slice(4).replace(/\scontent\s*=\s*(?:"[^"]*"|'[^']*')/, '');
    return `<svg${lacking.map(([name, value]) => ` ${name}="${value}"`).join('')}${rest}`;
  });
}

/**
 * How many letters a drawing has with all that its own names (`<!ENTITY>`) stand for in their places. Nine names, each of which
 * stands for ten of the one before, make a thousand million. Most browsers stop reading there, but Firefox 115 goes on, and
 * nothing on the page moves any more.
 */
function lengthInFull(text: string): number {
  const pieces = new Map<string, string>();
  let end = 0;
  for (const { 0: all, 1: name, 2: piece, index } of text.matchAll(/<!ENTITY\s+([^\s%]+)\s+("[^"]*"|'[^']*')/g)) {
    // If there are two of a name, the first one counts.
    if (!pieces.has(name!)) pieces.set(name!, piece!);
    end = index + all.length;
  }
  if (pieces.size === 0) return text.length;
  const lengths = new Map<string, number>();
  const inFull = (part: string, depth: number): number => {
    let length = part.length;
    for (const [, name] of part.matchAll(/&([^\s&;#]+);/g)) length += lengthOf(name!, depth);
    return length;
  };
  const lengthOf = (name: string, depth: number): number => {
    const known = lengths.get(name);
    if (known !== undefined) return known;
    // A thousand deep nobody goes but to do harm.
    if (depth > 1000) return Infinity;
    // That one of them stands for itself is a mistake, and every browser finds it at once.
    lengths.set(name, 0);
    const length = inFull(pieces.get(name) ?? '', depth + 1);
    lengths.set(name, length);
    return length;
  };
  return inFull(text.slice(end), 0);
}

/** A drawing with names in place of what is long in it, and the pieces that they stand for. */
interface Short {
  text: string;
  pieces: string[];
}

/**
 * Takes the long values out of a drawing. A photo is one, of several million letters. `toFile()` puts them back.
 *
 * Firefox begins anew with a tag each time that more of the file has come in. With a photo of 10 MB in one, the page stood
 * still for half a minute. A piece that has a name (`<!ENTITY>`) it reads once.
 */
function shorten(text: string): Short {
  const pieces: string[] = [];
  // Not with one expression for all of the value: Chrome and Firefox give up after a few million letters.
  const short = text.replace(/=\s*(?:"[^"<]*"|'[^'<]*')/g, (value) => (value.length < 2 ** 16 ? value
    : value.replace(/[\w\s+/,.-]{1000,16000}/g, (piece) => `&amp;jackofsome${pieces.push(piece) - 1};`)));
  return { text: short, pieces };
}

function parse(text: string): SVGSVGElement {
  const root: Element = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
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
    // A corner takes about eight letters, and a name that `shorten()` has put in stands for up to 16,000 of them.
    const line = part.getAttribute('d') ?? part.getAttribute('points') ?? '';
    const sum = { all: 1, places: 1 + line.length / 8 + (line.split('&').length - 1) * 2000 };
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
  const about: About = { moves: root.querySelector('animate, animateMotion, animateTransform, set') !== null, lacks: { pictures: false, fonts: [] } };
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
    // Safari leaves out a large one on a web page in the drawing, and only shows it later.
    if (part.localName === 'img') part.setAttribute('decoding', 'sync');
    const address = part.getAttribute('src') ?? part.getAttribute('href') ?? part.getAttributeNS(XLINK, 'href') ?? '';
    if (/^\s*(#|data:|$)/i.test(address)) continue;
    // An image gets nothing out of another file, and in its place some browsers show a torn picture.
    part.remove();
    about.lacks.pictures = true;
  }
  return about;
}

/** Where a font is not there, a browser takes one of these, or any other. */
const OTHERS = ['serif', 'monospace'];
/** The place for a line of letters. */
const LINE: Size = { width: 2000, height: 30 };

/**
 * The fonts that the letters in a drawing ask for, and that are not there. The browser takes others, and does not say so.
 *
 * So it draws the same letters with one of the others alone, and with the font before it. Where that makes no difference,
 * the font is not there. It does so in a drawing, because on the page there are other fonts than in one: those of the site,
 * and none of the drawing itself.
 */
async function lackingFonts(root: Element): Promise<string[]> {
  const { lists, letters, own } = fontsAskedIn(root);
  if (lists.length === 0) return [];
  const { width, height } = LINE;
  const lines = [[], ...lists].flatMap((names) => OTHERS.map((other) => [...names.map((name) => `'${name}'`), other].join()));
  const plain = (text: string) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);
  const image = await load(await wholeBlob([
    `<svg xmlns="${SVG}" width="${width}" height="${height * lines.length}"><style>${plain(own.rules)}</style>`,
    ...own.parts.map((part) => new XMLSerializer().serializeToString(part)),
    // Each in a drawing of its own, out of which nothing of it can hang down into the next one.
    ...lines.map((fonts, at) => `<svg y="${at * height}" width="${width}" height="${height}">`
      + `<text x="9" y="20" font-size="12" font-family="${plain(fonts)}">${plain(letters)}</text></svg>`),
    '</svg>',
  ], 'image/svg+xml'));
  const canvas = drawCanvas({ width, height: height * lines.length }, (context) => context.drawImage(image, 0, 0));
  try {
    const { data } = readPixels(canvas.getContext('2d')!);
    const size = width * height * 4;
    /** Whether a line is as it would be without the font. Only how solid each pixel is: black letters have no other color. */
    const isPlain = (line: number) => {
      for (let at = 3; at < size; at += 4) {
        if (Math.abs(data[line * size + at]! - data[(line % OTHERS.length) * size + at]!) > 2 * HAIR) return false;
      }
      return true;
    };
    const lacking = lists.filter((_, at) => OTHERS.every((_, other) => isPlain((at + 1) * OTHERS.length + other)));
    return [...new Set(lacking.map(([name]) => name!.slice(0, 50)))];
  } finally {
    freeCanvas(canvas);
  }
}

/** The place that the drawing had on a web page may still be written on it. It would move it out of the picture, or shrink it. */
const ALONE = 'display:block!important;position:static!important;max-width:none!important;max-height:none!important;'
  + 'margin:0!important;border:0!important;padding:0!important;color-scheme:only light!important';

interface Sizes {
  /** How large the drawing is. What is in it may go by that. */
  own: Size;
  /** How large its picture is to be. */
  picture: Size;
}

/** Gives a drawing its own size in whole pixels, and works out the one of its picture. */
function resize(root: SVGSVGElement, longest: number): Sizes {
  const { width, height } = sizeOf(root);
  const view = viewOf(root);
  const side = Math.max(width, height);
  // Divided first: `width * (longer / side)` is at times a hair less than a whole number, and 2999 pixels instead of 3000.
  const scaleTo = (longer: number) => ({ width: Math.round((width / side) * longer), height: Math.round((height / side) * longer) });
  const picture = safeSize(scaleTo(Math.max(SHARP, longest, side)));
  const saysIt = !view || pixelsOf(root.width) || pixelsOf(root.height);
  // One that is tens of millions of pixels wide no browser draws right.
  const own = fitWithin(saysIt ? { width, height } : scaleTo(WINDOW), 1e6);
  if (!view) root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  // What is in it has another shape than its size. Safari stretches that in a drawing in a drawing, but not one level down.
  else if (Math.abs((width * view.height) / (height * view.width) - 1) > 0.01) wrapUp(root, picture);
  // Whole pixels are not quite the shape of the drawing, and that would leave a line to see through at an edge.
  root.setAttribute('preserveAspectRatio', 'none');
  root.setAttribute('width', String(own.width));
  root.setAttribute('height', String(own.height));
  root.style.cssText += `;width:${own.width}px!important;height:${own.height}px!important;${ALONE}`;
  return { own, picture };
}

/** Puts all that is in a drawing into another one inside of it, which is fitted into this shape as the drawing itself was. */
function wrapUp(root: SVGSVGElement, { width, height }: Size): void {
  const inner = root.ownerDocument.createElementNS(SVG, 'svg');
  while (root.firstChild) inner.append(root.firstChild);
  inner.setAttribute('viewBox', root.getAttribute('viewBox')!);
  inner.setAttribute('preserveAspectRatio', root.getAttribute('preserveAspectRatio') ?? 'xMidYMid');
  inner.style.cssText = `width:100%!important;height:100%!important;${ALONE}`;
  root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  root.append(inner);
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

/** A drawing with more letters than this is not put into another one: it would take three times as long, and twice the memory. */
const MOST_IN_ANOTHER = 2 ** 24;

/**
 * The picture of a drawing. The browser draws it at its own size, inside of another drawing that is as large as the picture.
 * Lines that keep their width, sheets for a narrow page and strong blurs go by the size, and they come out differently
 * than in any browser if the drawing itself is made larger.
 */
async function draw(root: Element, pieces: string[], { own, picture }: Sizes): Promise<HTMLCanvasElement> {
  const size = ({ width, height }: Size) => `width="${width}" height="${height}"`;
  const file = await toFile({ text: new XMLSerializer().serializeToString(root), pieces });
  // By itself first: Firefox does not wait for the photos in a drawing in a drawing. But it shows those that it has already.
  const inner = await load(file);
  try {
    const image = file.size > MOST_IN_ANOTHER ? inner : await load(await toFile(shorten(
      `<svg xmlns="${SVG}" ${size(picture)} viewBox="0 0 ${own.width} ${own.height}" preserveAspectRatio="none">`
      + `<image ${size(own)} preserveAspectRatio="none" href="${inner.src}"/></svg>`)));
    await allIsThere();
    return drawCanvas(picture, (context) => context.drawImage(image, 0, 0, picture.width, picture.height));
  } finally {
    // It has them only for as long as this one is there.
    inner.removeAttribute('src');
  }
}

/** With all in its place again that `shorten()` has taken out. */
function toFile({ text, pieces }: Short): Promise<Blob> {
  const names = pieces.map((piece, at) => `<!ENTITY jackofsome${at} "${piece}">`);
  return wholeBlob(['<!DOCTYPE svg [', ...names, ']>', text.replace(/&amp;(jackofsome\d+;)/g, '&$1')], 'image/svg+xml');
}

async function load(file: Blob): Promise<HTMLImageElement> {
  const image = new Image();
  const from = (address: string) => new Promise((resolve, reject) => {
    // `decode()` does not wait for the pictures in a drawing in Firefox.
    image.onload = resolve;
    image.onerror = () => reject(new DrawingError('mistake'));
    image.src = address;
  });
  // From a file, Chrome and Safari would not let anybody read a canvas with a web page on it any more, and nothing could be
  // saved. They do if all of the drawing is in its address. But Safari takes no address for a drawing of 50 MB.
  await toAddress(file).then(from).catch(() => {
    const address = URL.createObjectURL(file);
    return from(address).finally(() => URL.revokeObjectURL(address));
  });
  return image;
}

/** So many drawings are around the dot, one in another: more than around the photos in anybody's drawing. */
const AROUND_THE_DOT = 4;
/** No browser took nearly as long until the dot could be seen. One that never shows it is not waited for. */
const LONGEST_WAIT = 5000;
let dots = 0;

/**
 * Waits until all that is in a drawing can be seen, once the drawing itself is loaded.
 *
 * Safari 16.4 to 18.2 says that a drawing is loaded while the pictures in it are still on their way, and those in these have
 * not even set out. 18.5 does not. Drawn at once, every other drawing came out empty. But pictures come in the order in which
 * they were asked for. So a dot is asked for after them, with more drawings around it, and once that can be seen, so can all
 * the rest. It takes up to 0.2 seconds (measured on 2027-01-02). In other browsers the dot is there at once.
 */
async function allIsThere(): Promise<void> {
  // With a number: a dot that the browser has seen before would be there before its turn.
  let dot = `<rect id="dot${dots++}" width="1" height="1"/>`;
  for (let at = 0; at < AROUND_THE_DOT; at++) {
    const address = `data:image/svg+xml;base64,${btoa(`<svg xmlns="${SVG}" width="1" height="1">${dot}</svg>`)}`;
    dot = `<image width="1" height="1" href="${address}"/>`;
  }
  const image = await load(new Blob([`<svg xmlns="${SVG}" width="1" height="1">${dot}</svg>`], { type: 'image/svg+xml' }));
  const canvas = drawCanvas({ width: 1, height: 1 }, () => {}, { willReadFrequently: true });
  try {
    for (const end = performance.now() + LONGEST_WAIT; performance.now() < end;) {
      canvas.getContext('2d')!.drawImage(image, 0, 0);
      if (!showsNothing(canvas)) return;
      await new Promise((resolve) => setTimeout(resolve, 4));
    }
  } finally {
    freeCanvas(canvas);
  }
}

function toAddress(file: Blob): Promise<string> {
  const reader = new FileReader();
  return new Promise((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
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
