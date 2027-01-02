import { REFUSING } from './endless.ts';
import { lookUpFonts, tellFontsApart, tellLanguages, tellUnknown } from './letters.ts';
import { NAMED } from './named.ts';
import { copySamples } from './samples.ts';
import { areCounted, isOnlyRoom, markUnnamed } from './unnamed.ts';
import { filledIn, findFilledIn, valuesAmong } from './xfa.ts';

/**
 * Runs in the worker, behind pdf.js. What reads the fonts, the texts and the pictures, pdf.js keeps to itself, and only the same
 * script can reach it. The order of these does not matter: each of them changes something else.
 */
export const BEHIND = [
  `(${tellLanguages})(PartialEvaluator);`,
  `(${markUnnamed})(PartialEvaluator, IdentityToUnicodeMap, FontRendererFactory, ${areCounted}, ${isOnlyRoom}, ${JSON.stringify([...NAMED])});`,
  `(${tellUnknown})(PartialEvaluator);`,
  `(${lookUpFonts})(PartialEvaluator);`,
  `(${tellFontsApart})(PartialEvaluator);`,
  `(${copySamples})(PDFImage);`,
  `(${findFilledIn})(AnnotationFactory, WidgetAnnotation, ${valuesAmong}, ${filledIn});`,
  REFUSING,
].join('\n');
