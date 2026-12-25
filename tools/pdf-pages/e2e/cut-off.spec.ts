import { expect, heic, jpeg, png, test, type TestFile } from '@jackofsome/e2e';

const [WIDTH, HEIGHT] = [320, 256];
const [RED, BLUE] = ['#c03030', '#3050c0'];
/** The band at the bottom is what goes missing first. */
const paint = (_x: number, y: number) => (y >= HEIGHT - 8 ? BLUE : RED);

const photos = [jpeg('photo.jpg', WIDTH, HEIGHT, paint), png('screen.png', WIDTH, HEIGHT, paint), heic('IMG_0001.heic', WIDTH, HEIGHT, paint)];
/** What a download or a copy leaves behind when it stops half-way. */
const half = ({ name, bytes }: TestFile): TestFile => ({ name: `half-${name}`, bytes: bytes.subarray(0, bytes.length / 2) });

test('half a photo is said to be incomplete and makes no page, and a whole one keeps its lowest rows', async ({ page, site, looks }) => {
  site.expectError(/^console\.error: Error: cutOff, because of Error: $/);
  await site.open('/pdf-pages');
  // Some programs leave out the two bytes that end a JPEG. Nothing of the picture is missing then.
  const endless = { name: 'endless.jpg', bytes: photos[0]!.bytes.subarray(0, -2) };
  await site.drop([...photos.map(half), ...photos, endless]);

  await expect(page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / })).toHaveCount(4);
  await expect(page.getByRole('alert').getByRole('listitem')).toHaveText(
    ['photo.jpg', 'screen.png', 'IMG_0001.heic'].map((name) => `half-${name}: The file is not complete: part of the image is missing. Download or copy it again.`),
  );
  const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
  for (const [index, { name }] of [...photos, endless].entries()) {
    const look = await looks.pdf(saved, { page: index + 1 });
    const [whole, band] = [look.find(RED, 12)!, look.find(BLUE, 12)!];
    expect(whole.width / whole.height, name).toBeCloseTo(WIDTH / (HEIGHT - 8), 1);
    expect(band, name).toBeNear({ x: whole.x, y: whole.y + whole.height, width: whole.width, height: (whole.width / WIDTH) * 8 }, 2);
  }
});
