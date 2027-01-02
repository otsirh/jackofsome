import { expect, test } from 'vitest';
import { filesOf } from '../../kit/test/code.ts';
import { MISSING } from '../src/oldBrowser.ts';
import { asksOf, asksOfStyle, type Ask } from './asks.ts';
import { lackOf, placesOf } from './lacking.ts';

/*
 * The site is made for browsers that are years old, and today's browsers, in which the tests run, have all that those lack.
 * So this goes through the code and holds whatever it asks of a browser against what the oldest ones have. What one of them
 * lacks may only be on this list, with the reason why that does no harm.
 *
 * In the code a name is fine only in the files that stand beside it: each place needs its own way without. In a style it is
 * fine everywhere, except `:has()`. What is fine for a name is fine for all that is given to it. `kit/files.ts` is short for
 * `packages/kit/src/files.ts`.
 */
type Fine = [names: string, files: string, why: string];
const FINE: Fine[] = [
  // Asked for first, or with something else in its place.
  ['Intl.Segmenter, Segmenter.segment', 'kit/breakLines.ts kit/files.ts diff/compare.ts json/parse.ts', 'Each has another way to take a text apart.'],
  ['Navigator.canShare, Navigator.share', 'kit/files.ts kit/shareSheet.ts', 'Without it there is no button for it.'],
  ['CanvasRenderingContext2D.getContextAttributes', 'image/encodeInWorker.ts image/lightPng.ts', 'Only Chromium comes to the first, and the second asks.'],
  ['ImageData: colorSpace, ImageData.colorSpace', 'image/heic.worker.ts', 'Firefox has none to this day. Without it the colors are turned into sRGB.'],
  ['FileSystemFileHandle.createWritable, FileSystemWritableFileStream.write', 'kit/blobs.ts', 'Only Chromium makes files that have no room, and comes to it.'],
  ['CanvasRenderingContext2D.lang', 'pdf/letters.ts', 'Without it a font is found by its name.'],
  ['PointerEvent.getCoalescedEvents', 'pdf-sign/signature/SignatureDialog.tsx', 'Without it a stroke has the points that came by themselves.'],
  ['TextMetrics.fontBoundingBoxAscent, TextMetrics.fontBoundingBoxDescent', 'annotate/draw.ts', 'The numbers of our own font stand beside it.'],
  ['VideoFrame.displayHeight, VideoFrame.displayWidth', 'pdf-redact/drawing.ts', 'Without it no picture is of this kind.'],
  ['KeyboardEvent.isComposing', 'kit/keys.ts', 'In Safari it ends too early, so the code of the key is asked for as well.'],
  // Missing, and the person is told what else there is.
  ['ClipboardItem, Clipboard.write', 'annotate/Annotator.tsx', 'The message says to download the picture instead.'],
  ['Clipboard.read, ClipboardItem.getType, ClipboardItem.types', 'annotate/AnnotateTool.tsx', 'The message says which keys to press instead.'],
  // Nobody misses it there.
  ['the event touchmove, the event touchstart, TouchEvent.changedTouches, TouchEvent.touches, TouchList.length, Touch.clientX, Touch.clientY, Touch.identifier',
    'kit/Hint.tsx kit/atWork.ts kit/holdPull.ts kit/useOnePointer.ts', 'Without a touch screen none of these events comes.'],
  ['the event contextmenu', 'pdf-pages/Tile.tsx pdf-redact/PageLayer.tsx', 'An iPhone has no such menu that would have to be kept away.'],
  ['the event selectstart', 'kit/takeHold.ts', 'On an iPhone nothing is selected by dragging.'],
  ['the event beforeunload', 'kit/guard.ts', 'An iPhone never asks before a page is left. README says what the site does about it.'],
  ['OffscreenCanvas.convertToBlob: type', 'image/encodeInWorker.ts', 'It is about WebP, which is never written there.'],
  // There in part, and the code goes by the part that is there.
  ['AbortSignal.timeout', 'web/service-worker.ts', 'Chrome gives the error another name, and nobody asks for it.'],
  ['BeforeUnloadEvent.returnValue', 'kit/guard.ts', 'Chrome asks the person whatever text it is given, which is what it is given one for.'],
  ['CanvasRenderingContext2D.font', 'pdf/letters.ts annotate/draw.ts pdf-sign/fonts.ts pdf-sign/signature/image.ts', 'Safari does not tell how bold it is, and nobody asks.'],
  ['KeyboardEvent.repeat', 'kit/atWork.ts kit/files.ts kit/keys.ts kit/saveKey.ts kit/secondPress.ts annotate/Annotator.tsx', 'Chrome is wrong only while several keys are held down.'],
  ['devicePixelRatio', 'kit/usePixelRatio.ts', 'In Safari it stays the same when the page is made larger, and so does what is drawn.'],
  ['style.overscrollBehavior', 'kit/holdPull.ts', 'It is for a page that can be scrolled.'],
  // A wish. Without it all is the same, only slower or less handsome.
  ['HTMLCanvasElement.getContext: willReadFrequently', 'image/readback.ts pdf/draw.ts pdf-redact/render.ts', 'It says what the canvas is for, and changes nothing that is on it.'],
  ['CanvasRenderingContext2D.imageSmoothingQuality', 'image/scale.ts annotate/cover.ts', 'Firefox makes a picture smaller in its one way.'],
  ['fetch: priority', 'web/service-worker.ts', 'The files come all the same.'],
  ['<input autoCapitalize>, <input autoCorrect>', 'pdf/PasswordDialog.tsx', 'Keyboards on screens are asked not to help, and that is for phones.'],
  ['<textarea autoCapitalize>, <textarea autoCorrect>', 'kit/TextPane.tsx', 'The same.'],

  // Styles.
  [':has()', 'web/shell.css kit/tokens.css annotate/annotate.module.css json/json.module.css pdf-compress/pdf-compress.module.css '
    + 'pdf-pages/pdf-pages.module.css pdf-redact/pdf-redact.module.css pdf-sign/pdf-sign.module.css resize/resize.module.css',
    'Most are for the button that shares, which Firefox does not have. README tells what the others are for.'],
  ['light-dark()', '', 'The build writes it for older browsers.'],
  ['color-mix()', '', 'Before it stands a color for those that cannot mix.'],
  ['paint-order', '', 'Where it does nothing, shadows make the outline.'],
  ['float: inline-start', '', 'Without it the sign of a line stands in the line.'],
  ['print-color-adjust, user-select, text-size-adjust, text-align: match-parent', '', 'The older name stands beside it.'],
  ['forced-color-adjust', '', 'Safari has no high contrast that would change the colors of a page.'],
  ['cursor, resize', '', 'On an iPhone there is no mouse to show it or to pull with.'],
  ['-webkit-touch-callout', '', 'Only an iPhone has what it turns off.'],
  ['-webkit-locale', '', 'It is for Safari alone.'],
  ['overflow-anchor', '', 'Safari without it does not hold a text in its place, which is what it turns off.'],
  ['overscroll-behavior-x', '', 'It is for a page that can be scrolled.'],
  ['text-spacing-trim', '', 'Only Chrome brings such signs closer together, and only since it knows this.'],
  ['accent-color', '', 'Safari does not make sure that the tick can be seen on it. On each of ours white can be.'],
  ['text-wrap', '', 'The lines of a heading are not as even.'],
  ['zoom', '', 'The printed home page may take another sheet.'],
];

/** What the data says nothing about. All of it is older than the oldest browsers, or comes with something that is on the list. */
const UNKNOWN = `
  Image NodeFilter NodeFilter.SHOW_TEXT WebAssembly WebAssembly.Memory SVGLength.SVG_LENGTHTYPE_NUMBER SVGLength.SVG_LENGTHTYPE_PX
  ArrayIterator.next RegExpStringIterator.next IteratorReturnResult.done IteratorReturnResult.value IteratorYieldResult.done IteratorYieldResult.value
  RegExpExecArray.groups RegExpExecArray.index SegmentData.index SegmentData.segment NumberFormatPart.type NumberFormatPart.value
  ReadableStreamReadDoneResult.done ReadableStreamReadDoneResult.value ReadableStreamReadValueResult.done ReadableStreamReadValueResult.value
  CanvasRenderingContext2DSettings.alpha CanvasRenderingContext2DSettings.colorSpace LockInfo.name LockManagerSnapshot.held
  -webkit-box-orient -webkit-print-color-adjust -webkit-text-size-adjust -webkit-user-select
`.trim().split(/\s+/);

// What only the tests and the publishing are made of never gets to a person.
const code = filesOf('{apps,packages,tools}/*/src/**/*.{ts,tsx}').filter((file) => !/^packages\/(e2e|deploy)\/|\/locales\//.test(file));
const asks = [...asksOf(code), ...filesOf('{apps,packages,tools}/*/src/**/*.css').flatMap((file) => asksOfStyle(file))];

interface TooNew { what: string; file: string; lack: string[]; sentence: string }

const tooNew = (all: Ask[]): TooNew[] => all.flatMap((ask) => placesOf(ask).flatMap(([what, place]) => {
  const lack = lackOf(place);
  return lack.length > 0 ? [{ what, file: ask.at.replace(/^\w+\/|src\/|:\d+$/g, ''), lack, sentence: `${ask.at} asks for ${what}, which ${lack.join(', ')}.` }] : [];
}));
const found = tooNew(asks);

const isFine = ([names, files]: Fine, { what, file }: TooNew) =>
  names.split(', ').some((name) => what === name || what.startsWith(`${name}: `)) && (!files || files.split(' ').includes(file));

test('what one of the oldest browsers lacks is asked for only where the code can do without', () => {
  expect(found.filter((one) => !FINE.some((fine) => isFine(fine, one))).map(({ sentence }) => sentence)).toEqual([]);
});

test('nothing stays on the list that nobody asks for any more, or that all the browsers have', () => {
  const isNeeded = (names: string, files: string) => found.some((one) => isFine([names, files, ''], one));
  expect(FINE.flatMap(([names, files]) => [
    ...names.split(', ').filter((name) => !isNeeded(name, files)),
    ...files.split(' ').filter((file) => file && !isNeeded(names, file)).map((file) => `${names} in ${file}`),
  ])).toEqual([]);
});

test('of everything that the code asks for it is known since when the browsers have it', () => {
  // A style can have names of our own, and every function has a prototype.
  const unknown = asks.filter((ask) => ask.kind !== 'attribute' && !/^(--.*|prototype)$/.test(ask.name) && placesOf(ask).length === 0);
  const names = new Map(unknown.map(({ of, name, at }) => [[...of.slice(0, 1), name].join('.'), at]));
  expect([...names].filter(([name]) => !UNKNOWN.includes(name)).map(([name, at]) => `The data knows nothing of ${name} (${at}).`)).toEqual([]);
  expect(UNKNOWN.filter((name) => !names.has(name)), 'on the list, and not asked for').toEqual([]);
});

test('what an old browser lacks, one that the tests make old lacks as well', () => {
  const lost = MISSING.map(([where, name]) => `${where.replace('.prototype', '')}.${name}`.replace('globalThis.', ''));
  // What one of today's browsers still lacks is missing in the tests anyway.
  const isThereToday = (lack: string[]) => lack.every((one) => one.includes('before version')) && lack.some((one) => one.includes('does not have'));
  const scripts = found.filter(({ what, lack }) => /^[A-Z][\w.]+$/.test(what) && isThereToday(lack));
  expect(scripts.length).toBeGreaterThan(5);
  const kept = scripts.filter(({ what }) => !lost.some((name) => name === what || name.split('.').at(-1) === what.split('.')[0]));
  expect([...new Set(kept.map(({ what }) => `${what} has to be in LEARNED, in oldBrowser.ts`))]).toEqual([]);
});

test('whatever the way in which the code asks for something, it is seen', () => {
  const seen = tooNew(asksOf(['packages/e2e/test/tooNewSample.tsx']));
  expect([...new Set(seen.map(({ what }) => what))].sort()).toEqual([
    '<input autoCorrect>', '<link rel>: modulepreload', '<search>', 'Array.toSorted', 'ClipboardItem', 'Element.checkVisibility',
    'HTMLCanvasElement.getContext: willReadFrequently', 'Intl.Segmenter', 'TextMetrics.fontBoundingBoxAscent', 'TextMetrics.fontBoundingBoxDescent',
    'fetch: priority', 'text-wrap', 'text-wrap: balance', 'the event scrollend',
  ]);
  expect(seen.map(({ sentence }) => sentence)).toContain(
    'packages/e2e/test/tooNewSample.tsx:4 asks for TextMetrics.fontBoundingBoxAscent, which Firefox does not have before version 116.');

  const style = `/* .a:has(b) { zoom: 2 } */
.a:has(> b), .b::after { content: "zoom: 2"; color: light-dark(#fff, black);
  zoom: .5 }
@starting-style { .a { color: red } }`;
  expect(tooNew(asksOfStyle('a.css', style)).map(({ sentence }) => sentence.replace(/, which.*/, ''))).toEqual([
    'a.css:2 asks for :has()', 'a.css:2 asks for light-dark()', 'a.css:3 asks for zoom', 'a.css:4 asks for @starting-style',
  ]);
});
