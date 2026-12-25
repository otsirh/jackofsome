import { expect, heic, jpeg, png, test, type TestFile } from '@jackofsome/e2e';

const [WIDTH, HEIGHT] = [320, 256];
const [RED, BLUE] = ['#c03030', '#3050c0'];
/** The band at the bottom is what goes missing first. */
const paint = (_x: number, y: number) => (y >= HEIGHT - 8 ? BLUE : RED);

const photo = jpeg('photo.jpg', WIDTH, HEIGHT, paint);
/** Some programs leave out the two bytes that end a JPEG. Nothing of the picture is missing then. */
const endless = { name: 'endless.jpg', bytes: photo.bytes.subarray(0, -2) };
/** What a download or a copy leaves behind when it stops half-way. */
const half = ({ name, bytes }: TestFile): TestFile => ({ name: `half-${name}`, bytes: bytes.subarray(0, bytes.length / 2) });

test('half an image is said to be incomplete and does not open, and a whole one keeps its lowest rows', async ({ page, site, looks }) => {
  site.expectError(/^console\.error: Error: $/);
  await site.open('/annotate');
  const canvas = page.getByRole('img', { name: 'Image with annotations' });
  const download = page.getByRole('button', { name: 'Download' });
  for (const [whole, savedAs] of [
    [endless, 'endless-marked.jpg'],
    [png('screen.png', WIDTH, HEIGHT, paint), 'screen-marked.png'],
    [heic('IMG_0001.heic', WIDTH, HEIGHT, paint), 'IMG_0001-marked.jpg'],
  ] as const) {
    await site.drop(half(whole));
    await expect(page.getByRole('alert')).toHaveText('The file is not complete: part of the image is missing. Download or copy it again.');
    await expect(canvas).toBeHidden();
    await expect(download).toBeHidden();

    await site.drop(whole);
    const saved = await site.download(download);
    expect(saved.name).toBe(savedAs);
    const look = await looks.picture(saved);
    expect([look.width, look.height], whole.name).toEqual([WIDTH, HEIGHT]);
    expect(look.part({ x: 0, y: 0, width: WIDTH, height: HEIGHT - 10 }), whole.name).toLookLike(RED);
    expect(look.part({ x: 0, y: HEIGHT - 6, width: WIDTH, height: 6 }), whole.name).toLookLike(BLUE);
    await page.getByRole('button', { name: 'Another image' }).click();
  }
});
