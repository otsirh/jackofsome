import { REFUSING } from './endless.ts';
import { lookUpFonts, tellLanguages, tellUnknown } from './letters.ts';
import { areCounted, markUnnamed } from './unnamed.ts';

/**
 * Runs in the worker, behind pdf.js. What reads the fonts, the texts and the pictures, pdf.js keeps to itself, and only the same
 * script can reach it. The order of these does not matter: each of them changes something else.
 */
export const BEHIND = [
  `(${tellLanguages})(PartialEvaluator);`,
  `(${markUnnamed})(PartialEvaluator, IdentityToUnicodeMap, ${areCounted}, FontRendererFactory);`,
  `(${tellUnknown})(PartialEvaluator);`,
  `(${lookUpFonts})(PartialEvaluator);`,
  REFUSING,
].join('\n');
