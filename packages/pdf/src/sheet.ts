/**
 * The sheet that every page is measured against, in points: as wide as Letter and as long as A4. A page is read on a
 * screen or printed to fit, whatever size its file gives it, and a phone makes each page as large as the photo on it:
 * a metre or more.
 */
const SHEET = { short: 612, long: 842 };

/**
 * What is so many times as long as it is wide is as long as two sheets, one below the other. A chat or a web page that was
 * saved in one piece is, and nobody reads it as a whole: fitted onto one sheet it would be a strip a finger wide. It is read
 * in pieces, each as wide as the sheet. What is seen whole is shorter: a slide, and all that a phone has on its screen.
 */
const IN_PIECES = (2 * SHEET.long) / SHEET.short;

/** Whether a page or a picture of this shape is read in pieces, one below the other, or one beside the other if it is a wide one. */
export const isReadInPieces = (width: number, height: number): boolean => Math.max(width, height) >= Math.min(width, height) * IN_PIECES;

/** How many inches one unit of a page takes when the page is read: fitted onto the sheet, or piece by piece. */
export function unitOnSheet(width: number, height: number): number {
  const [short, long] = [Math.min(width, height), Math.max(width, height)];
  const whole = Math.min(SHEET.long / long, SHEET.short / short);
  // One that is a little shorter counts as a little narrower than the sheet. If its width counted for nothing until it is long
  // enough, a hair more of length would make everything on it twice as large.
  const inPieces = (SHEET.short / short) * Math.min(1, long / short / IN_PIECES);
  return Math.max(whole, inPieces) / 72;
}
