import { expect, png, test, textFile, type TestFile } from '@jackofsome/e2e';
import sharp from 'sharp';

// Which files hold a picture that moves is in `tools/resize/e2e/animations.spec.ts`.

/** A picture with a frame for each of these colors. */
async function film(kind: 'gif' | 'webp', ...colors: string[]): Promise<TestFile> {
  const frames = colors.map((color) => Buffer.from(png('frame.png', 60, 40, color).bytes));
  const [name, picture] = frames.length > 1 ? ['moving', sharp(frames, { join: { animated: true } })] as const : ['still', sharp(frames[0])] as const;
  return { name: `${name}.${kind}`, type: `image/${kind}`, bytes: await picture[kind]().toBuffer() };
}

const RED = '#e61919';
const BLUE = '#1932e6';
const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect width="60" height="40" fill="${RED}"><animate attributeName="x" to="60" dur="1s"/></rect></svg>`;

test('of a picture that moves it is said that it becomes a still one, and of no other', async ({ page, site }) => {
  await site.open('/annotate');
  const told = page.getByRole('status').filter({ hasText: 'An animation becomes a still image.' });
  for (const [file, times] of [
    [await film('gif', RED, BLUE), 1], [await film('gif', RED), 0], [await film('webp', RED, BLUE), 1], [await film('webp', RED), 0], [textFile('moving.svg', drawing), 1],
  ] as const) {
    await site.drop(file, page.locator('main'));
    await expect(told, file.name).toHaveCount(times);
  }
});
