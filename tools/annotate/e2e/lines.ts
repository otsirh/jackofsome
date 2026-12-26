import { expect, png, type Box, type Look, type Looks, type Page, type Place, type Site } from '@jackofsome/e2e';

// Where the lines of a text are, on the screen and in the file.

export const RED = '#e0261b';
/** So small that every screen shows it as it is: each pixel is the same one in the file, and the letters have the same size. */
export const [WIDTH, HEIGHT] = [340, 500];

export const canvas = (page: Page) => page.locator('canvas');
export const draft = (page: Page) => page.locator('textarea');
export const text = (page: Page) => page.locator('[data-shape]');
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** How high a line is in letters of the middle size, which here has 17 pixels. */
export const LINE = 17 * 1.2;
/**
 * The lines of a text that starts this far from the top, each as far as the middle of its height shows it. The signs of the
 * lines above and below can reach into the rest, and a comma is below it.
 */
export function linesFrom(look: Look, top: number, height = LINE): Box[] {
  const middles = Array.from({ length: Math.floor((HEIGHT - top) / height) }, (_, index) => Math.round(top + (index + 0.4) * height));
  return middles.flatMap((y) => {
    const found = look.part({ x: 0, y, width: WIDTH, height: Math.round(0.25 * height) }).find(RED, 60);
    return found ? [{ ...found, y: y + found.y }] : [];
  });
}
/** What the picture holds on the screen, without the frame around a text that is selected. */
export async function drawn(page: Page, looks: Looks): Promise<Look> {
  const bytes = await canvas(page).evaluate((canvas: HTMLCanvasElement) => new Promise<Uint8Array>((resolve) => {
    canvas.toBlob(async (blob) => resolve(new Uint8Array(await blob!.arrayBuffer())));
  }));
  return looks.picture({ bytes });
}

export async function openPaper(page: Page, site: Site): Promise<void> {
  // All of it is seen at once.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 1000 });
  await site.open('/annotate');
  await site.drop(png('paper.png', WIDTH, HEIGHT, '#ffffff'));
  await button(page, 'Text').click();
}

/** Clicks at this place, and pastes a text there. */
export async function paste(page: Page, site: Site, at: Place, text: string): Promise<void> {
  await site.clickAt(canvas(page), at, WIDTH);
  await expect(draft(page)).toBeFocused();
  await page.keyboard.insertText(text);
}

/** Each line starts and ends where it did, give or take so many pixels. */
export function expectSame(now: Box[], before: Box[], within: number, where: string): void {
  expect(now.length, `How many lines there are ${where}`).toBe(before.length);
  const start = ({ x, y }: Box) => ({ x, y });
  const end = ({ x, y, width }: Box) => ({ x: x + width, y });
  for (const [index, line] of before.entries()) {
    expect(start(now[index]!), `The start of line ${index + 1} ${where}`).toBeNear(start(line), within);
    expect(end(now[index]!), `The end of line ${index + 1} ${where}`).toBeNear(end(line), within);
  }
}
