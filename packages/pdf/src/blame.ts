/**
 * How pdf.js says that something is wrong with a file. Its worker sends on what it ends with as text, with the kind in
 * front, except for the few kinds that the page knows too.
 */
const OF_THE_FILE = /^(InvalidPDFException|FormatError|ParserEOFException|XRefEntryException|Error: Page index \d+ not found|Error: Brotli error code)/;

/** Whether pdf.js blames the file. If it does not, something else has gone wrong, and that is no reason to call a file damaged. */
export function blamesFile(error: unknown): boolean {
  const { name, details = name } = Object(error) as { name?: string; details?: string };
  return OF_THE_FILE.test(String(details));
}

/** Whether the browser has no room for something. That is all it says then, each in its own words, and no fault of the file. */
export function lacksRoom(error: unknown): boolean {
  const { name, message, details = `${name}: ${message}` } = Object(error) as { name?: string; message?: string; details?: string };
  return /^(RangeError|InternalError).*(allocation|out of memory)/i.test(details);
}
