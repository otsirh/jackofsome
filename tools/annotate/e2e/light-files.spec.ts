import { expect, grain, png, test, type Paint } from '@jackofsome/e2e';

const [WIDTH, HEIGHT] = [900, 600];
/** Any number, but always the same one for the same two. */
const dice = (one: number, other: number) => parseInt(grain(one, other).slice(1), 16);
/** Small letters as on a screen, some lines of them red, some blue and some green. */
const screen: Paint = (x, y) => {
  const line = Math.floor(y / 14);
  const letter = dice(Math.floor(x / 8), line) % 26;
  const isInk = x % 8 < 6 && y % 14 < 9 && dice(letter * 8 + (x % 8), y % 14) % 5 < 2;
  return isInk ? ['#c02020', '#2040c0', '#208040'][line % 3]! : '#ffffff';
};

test('a picture of a screen is saved as a light PNG, and keeps every pixel that is not under a mark', async ({ page, site, looks }) => {
  const original = png('screen.png', WIDTH, HEIGHT, screen);
  await site.open('/annotate');
  await site.drop(original);
  await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 450], [300, 550], WIDTH);
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  expect(saved.name).toBe('screen-marked.png');
  expect(saved.bytes.length).toBeLessThan(80_000);
  // The arrow is in the lower part.
  const upper = { x: 0, y: 0, width: WIDTH, height: 400 };
  expect((await looks.picture(saved)).part(upper)).toLookLike((await looks.picture(original)).part(upper), { within: 0 });
});

test('a file that takes a while to be made says so on the button, and no second one is made meanwhile', async ({ page, site }) => {
  // The worker hears of everything late, as if the picture were a photo of many megapixels.
  await page.addInitScript(() => {
    const { postMessage } = Worker.prototype;
    Worker.prototype.postMessage = function (this: Worker, ...message: unknown[]) {
      setTimeout(() => postMessage.apply(this, message as Parameters<typeof postMessage>), 500);
    };
  });
  await site.open('/annotate');
  await site.drop(png('screen.png', 300, 200, '#c03030'));
  const button = page.getByRole('button', { name: 'Download' });
  await site.download(async () => {
    await button.click();
    await expect(button).toContainText('Preparing…');
    await expect(button).toBeDisabled();
  });
  await expect(button).toBeEnabled();
});
