import { PDFHexString, PDFName, PDFStream, PDFString, type PDFDict } from '@cantoo/pdf-lib';
import { unpacked } from '../content.ts';
import { textIn } from './names.ts';

const [SCRIPT, NEXT] = ['JS', 'Next'].map(PDFName.of) as [PDFName, PDFName];

/** The script of an action, if it has one. Of a damaged one, what comes before the damage. */
export function scriptOf(action: PDFDict): string | undefined {
  const script = action.lookup(SCRIPT);
  return script instanceof PDFStream ? textIn(PDFHexString.fromBytes(unpacked(script, { upToDamage: true }))) : textIn(script);
}

export const setScript = (action: PDFDict, script: string): void => action.set(SCRIPT, PDFHexString.fromText(script));

/** Takes away what an action does. It stays as one that does nothing, for those that follow it to go on. */
export function silence(action: PDFDict): void {
  for (const key of action.keys()) if (key !== NEXT) action.delete(key);
  action.set(PDFName.of('S'), PDFName.of('JavaScript'));
  action.set(SCRIPT, PDFString.of(''));
}

/** A name written out in a script. With a backslash in it, it would have to be worked out first. */
const TEXT = String.raw`(?:"[^"\\\r\n]*"|'[^'\\\r\n]*')`;

/** How a script reaches for fields: for a single one, or for a list, in what Acrobat writes for a sum and in what clears some of them. */
const REACHING = new RegExp(
  String.raw`(\bgetField\s*\(\s*)(${TEXT})(?=\s*\))`
  + String.raw`|(\b(?:AFSimple_Calculate\s*\(\s*${TEXT}\s*,|resetForm\s*\()\s*(?:new\s+Array\s*\(|\[)\s*)(${TEXT}(?:\s*,\s*${TEXT})*)(?=\s*[)\]]\s*\))`, 'g');

/** Whatever else may have to do with the names of fields, such as a name put together from parts. */
const OTHERWISE = /getField|getNthFieldName|numFields|AFSimple_Calculate|(?:reset|submit|mail)Form|exportAs|(?:add|remove)Field|targetName|\.\s*name\b|\b(?:eval|Function|global)\b/;

/** The same script with other names of fields. */
export const renameFields = (script: string, nameFor: (written: string) => string): string => script
  // Acrobat keeps the formula that somebody typed in front of what it has made of it.
  .replace(/\/\*\*\s*BVCALC[^]*?(?:\*\/|$)/g, '')
  .replace(REACHING, (_, one = '', single = '', several = '', list = '') => one + several
    + ((single || list) as string).replace(new RegExp(TEXT, 'g'), (text) => text[0] + nameFor(text.slice(1, -1)) + text[0]));

/** The fields that a script reaches for. Nothing if nobody can say that without running it. */
export function fieldsNamedIn(script: string): string[] | undefined {
  if (OTHERWISE.test(script.replace(REACHING, ''))) return undefined;
  const named: string[] = [];
  renameFields(script, (written) => {
    named.push(written);
    return written;
  });
  return named;
}

const NOT_CODE = /\/\*[^]*?(?:\*\/|$)|\/\/.*|"(?:[^"\\\r\n]|\\[^])*"|'(?:[^'\\\r\n]|\\[^])*'/g;

/** The names in a script, each with whether it is given a value there. What belongs to something else is not among them, as in `event.value`. */
function* wordsIn(script: string): Generator<[word: string, isGiven: boolean]> {
  let before = '';
  for (const [, owner = '', word, given] of script.replace(NOT_CODE, ' ').matchAll(/(this\s*\.\s*|\.\s*)?([\p{L}\p{N}_$]+)(\s*=(?!=))?/gu)) {
    if (!owner.startsWith('.')) yield [word!, given !== undefined || ['function', 'var', 'let', 'const'].includes(before)];
    before = word!;
  }
}

/** The functions and the variables that a script makes, which others can use. */
export const madeIn = (script: string): string[] => Array.from(wordsIn(script)).flatMap(([word, isGiven]) => (isGiven ? [word] : []));

/** Whether a script uses one of these without having made it itself. */
export function usesAnyOf(script: string, words: ReadonlySet<string>): boolean {
  const own = new Set<string>();
  for (const [word, isGiven] of words.size > 0 ? wordsIn(script) : []) {
    if (isGiven) own.add(word);
    else if (words.has(word) && !own.has(word)) return true;
  }
  return false;
}
