import { lacksRoom } from './blame.ts';
import { mendBrotli, unpackForPage } from './brotli.ts';
import { REFUSING } from './endless.ts';
import { lookUpFonts, tellFontsApart, tellLanguages, tellUnknown } from './letters.ts';
import { NAMED } from './named.ts';
import { copySamples } from './samples.ts';
import { average, makeSmaller } from './smaller.ts';
import { areCounted, isOnlyRoom, markUnnamed } from './unnamed.ts';
import { filledIn, findFilledIn, valuesAmong } from './xfa.ts';

/**
 * Runs in the worker, behind pdf.js. What reads the fonts, the texts and the pictures, pdf.js keeps to itself, and only the same
 * script can reach it. Each of these changes something else, and only the last one has to be the last: it refuses what those before
 * it would never come to an end with.
 */
export const BEHIND = [
  `(${mendBrotli})(BrotliStream, PredictorStream, NullStream, Stream, Parser, Page);`,
  `(${unpackForPage})(pdfjsWorker, Parser, Stream, Dict, ${lacksRoom}, globalThis);`,
  `(${tellLanguages})(PartialEvaluator);`,
  `(${markUnnamed})(PartialEvaluator, IdentityToUnicodeMap, FontRendererFactory, ${areCounted}, ${isOnlyRoom}, ${JSON.stringify([...NAMED])});`,
  `(${tellUnknown})(PartialEvaluator);`,
  `(${lookUpFonts})(PartialEvaluator);`,
  `(${tellFontsApart})(PartialEvaluator);`,
  `(${copySamples})(PDFImage);`,
  `(${makeSmaller})(ImageResizer, PDFImage, ${average});`,
  `(${findFilledIn})(AnnotationFactory, WidgetAnnotation, ${valuesAmong}, ${filledIn});`,
  REFUSING,
].join('\n');
