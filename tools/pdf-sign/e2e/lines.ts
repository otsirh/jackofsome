import { expect, readPdf, test, type Box, type Look, type Looks, type Page, type Site, type TestFile } from '@jackofsome/e2e';

// Where the lines of a text are, on the screen and in the file.

/** A part of page 1, from its top left corner, in points. */
export interface Part {
  name: string;
  box: Box;
}

/** How high a line is in letters of 12 points. */
const LINE = 14.4;

/**
 * The middle of each line of a text that was written where the person has clicked, and of the one after the last, where
 * nothing should be. The signs of the lines above and below can reach into the rest.
 */
export const linesAt = (name: string, { x, y, width }: Omit<Box, 'height'>, count: number): Part[] =>
  Array.from({ length: count + 1 }, (_, index) => ({ name: `${name}, line ${index + 1}`, box: { x, y: y + index * LINE - 2, width, height: 6 } }));

/** A line of letters: where it starts and ends, in points from the corner of its part. */
export interface Row { top: number; bottom: number; left: number; right: number }

/** A picture that shows the page: where its corner is, and how many pixels a point of it takes. */
interface View { look: Look; left: number; top: number; scale: number }

function rowsIn({ look, left, top, scale }: View, { x, y, width, height }: Box): Row[] {
  const [startX, startY] = [Math.ceil(left + x * scale), Math.ceil(top + y * scale)];
  const part = look.part({ x: startX, y: startY, width: Math.floor(width * scale) - 1, height: Math.floor(height * scale) - 1 });
  const across = (pixels: number) => (startX + pixels - left) / scale - x;
  const down = (pixels: number) => (startY + pixels - top) / scale - y;
  const rows: Row[] = [];
  let isEmpty = true;
  for (let line = 0; line < part.height; line++) {
    // Fields and frames are blue, and only the letters have little blue in them.
    const dark = Array.from({ length: part.width }, (_, column) => column).filter((column) => part.pixels[(line * part.width + column) * 4 + 2]! < 128);
    if (dark.length > 0) {
      if (isEmpty) rows.push({ top: down(line), bottom: 0, left: width, right: 0 });
      const row = rows.at(-1)!;
      Object.assign(row, { bottom: down(line + 1), left: Math.min(row.left, across(dark[0]!)), right: Math.max(row.right, across(dark.at(-1)! + 1)) });
    }
    isEmpty = dark.length === 0;
  }
  return rows;
}

/** The screen as the person sees it, pixel by pixel. All of page 1 has to be in the window. */
export async function linesOnScreen(page: Page, looks: Looks, parts: Part[], pageWidth: number): Promise<Row[][]> {
  // The page starts at a part of a pixel. What it is called depends on the language.
  const sheet = (await page.getByRole('region').first().boundingBox())!;
  const clip = { x: Math.floor(sheet.x), y: Math.floor(sheet.y), width: Math.ceil(sheet.width) + 1, height: Math.ceil(sheet.height) + 1 };
  const look = await looks.picture({ bytes: await page.screenshot({ scale: 'device', clip }) });
  const ratio = look.width / clip.width;
  const view = { look, left: (sheet.x - clip.x) * ratio, top: (sheet.y - clip.y) * ratio, scale: (sheet.width / pageWidth) * ratio };
  return parts.map(({ box }) => rowsIn(view, box));
}

/** The file can be looked at more closely. */
export async function linesInFile(looks: Looks, file: TestFile, parts: Part[]): Promise<Row[][]> {
  const view = { look: await looks.pdf(file, { scale: 3 }), left: 0, top: 0, scale: 3 };
  return parts.map(({ box }) => rowsIn(view, box));
}

/** Every line of these parts is where it was seen, give or take a point. `height` is how much its height may be off by. */
export function expectSame(seen: Row[][], now: Row[][], parts: Part[], where: string, height = 1): void {
  // Where a text is in the middle or on the right, Chrome 109 gives the space at the end of a line a place as well, up to 4 points.
  const across = test.info().project.name === 'chrome109' ? 4 : 1;
  for (const [part, { name }] of parts.entries()) {
    const [before, after] = [seen[part]!, now[part]!];
    expect.soft(after.length, `Lines of “${name}” ${where}`).toBe(before.length);
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      const apart = before.map((row, index) => Math.abs(row[side] - (after[index]?.[side] ?? NaN)));
      expect.soft(Math.max(...apart), `How many points the ${side} of each line of “${name}” is ${where} from where it was seen: ${apart.map((points) => points.toFixed(2)).join(', ')}`).toBeLessThanOrEqual(side === 'top' || side === 'bottom' ? height : across);
    }
  }
}

/** Looks at every line of these parts of the page, on the screen and in the file. */
export async function expectSameLines({ page, site, looks }: { page: Page; site: Site; looks: Looks }, parts: Part[], height?: number): Promise<TestFile> {
  await page.mouse.move(1, 1);
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  const { width } = (await readPdf(saved)).pages[0]!;
  expectSame(await linesOnScreen(page, looks, parts, width), await linesInFile(looks, saved, parts), parts, 'in the file', height);
  return saved;
}
