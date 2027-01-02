import { expect, jpeg, pdf, test } from '@jackofsome/e2e';

const [WIDTH, HEIGHT] = [600, 400];
const INK = [32, 52, 140];
const PAPER = [236, 233, 226];
const SKIN = [141, 92, 62];
const inLight = (color: number[], light: number) => `#${color.map((channel) => Math.round(channel * light).toString(16).padStart(2, '0')).join('')}`;

/** A pen went up and down in the middle of the sheet, 300 wide and 112 high. */
const sheet = (x: number, y: number) => (x >= 150 && x < 450 && Math.abs(y - 200 - 50 * Math.sin(x / 22)) < 6 ? INK : PAPER);
/** How deep it is in a thumb that comes in from the right, below the signature. */
const inThumb = (x: number, y: number) => 40 - Math.hypot(Math.min(0, x - 490), y - 320);
/** How deep it is in the shadow of four fingers in the sun. They come in from below, and two of them reach the signature. */
const inShadow = (x: number, y: number) => Math.max(...[200, 260, 320, 380].map((finger, at) => 26 - Math.hypot(x - finger, Math.min(0, y - 270 - 14 * (at % 2)))));
/** Its edge is four pixels wide. */
const shade = (x: number, y: number) => 1 - 0.5 * Math.min(1, Math.max(0, 0.5 + inShadow(x, y) / 4));

const photos = {
  'the thumb that holds the sheet': jpeg('thumb.jpg', WIDTH, HEIGHT, (x, y) =>
    (inThumb(x, y) > 0 ? inLight(SKIN, Math.min(1, 0.6 + inThumb(x, y) / 60)) : inLight(sheet(x, y), 1))),
  'the sharp shadow of a hand': jpeg('shadow.jpg', WIDTH, HEIGHT, (x, y) => inLight(sheet(x, y), shade(x, y))),
};

for (const [what, photo] of Object.entries(photos)) {
  test(`${what} does not get on the page with a signature from a photo`, async ({ page, site, looks }) => {
    await site.open('/pdf-sign');
    await site.drop(await pdf('contract.pdf', ['']));
    await page.getByRole('button', { name: 'Signature' }).click();
    const dialog = page.getByRole('dialog', { name: 'Your signature' });
    await dialog.getByRole('tab', { name: 'Photo' }).click();
    await site.give(photo, dialog);
    await expect(dialog.getByRole('img', { name: 'Signature' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Place signature' }).click();
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));

    const look = await looks.pdf(saved);
    const ink = look.find(inLight(INK, 1), 60)!;
    expect(Math.abs(ink.width / ink.height - 300 / 112), 'All of the signature is there').toBeLessThan(0.15);
    // Everything else is white, or between white and the ink, as the edge of a stroke is. What is left of a hand or a shadow has less
    // blue. The ink may have more of it: where the shadow ends on a stroke, a little of that gets too bright.
    let others = 0;
    for (let at = 0; at < look.pixels.length; at += 4) {
      const part = (255 - look.pixels[at]!) / (255 - INK[0]!);
      if ([1, 2].some((channel) => 255 - part * (255 - INK[channel]!) - look.pixels[at + channel]! > 40)) others++;
    }
    expect(others, 'Pixels that are neither paper nor ink').toBe(0);
  });
}
