import { expect, grain, heic, jpeg, png, readZip, test, type TestFile } from '@jackofsome/e2e';

const [WIDTH, HEIGHT] = [320, 256];
const [RED, GREEN, BLUE] = ['#c03030', '#30a050', '#3050c0'];
/** Two halves, and a band of a colour of its own at the bottom, which is what goes missing first. */
const paint = (x: number, y: number) => (y >= HEIGHT - 8 ? BLUE : x < WIDTH / 2 ? RED : GREEN);

const photos = [jpeg('photo.jpg', WIDTH, HEIGHT, paint), png('screen.png', WIDTH, HEIGHT, paint), heic('IMG_0001.heic', WIDTH, HEIGHT, paint)];
/** What a download or a copy leaves behind when it stops half-way. */
const half = ({ name, bytes }: TestFile): TestFile => ({ name: `half-${name}`, bytes: bytes.subarray(0, bytes.length / 2) });

test('half an image is said to be incomplete and leaves no file, and a whole one keeps its lowest rows', async ({ page, site, looks }) => {
  site.expectError(/^console\.error: Error: $/);
  await site.open('/resize');
  // Some programs leave out the two bytes that end a JPEG. Nothing of the picture is missing then.
  const endless = { name: 'endless.jpg', bytes: photos[0]!.bytes.subarray(0, -2) };
  await site.give([...photos.map(half), ...photos, endless]);
  await page.getByRole('button', { name: 'PNG', exact: true }).click();

  for (const { name } of photos) {
    const row = page.getByRole('listitem').filter({ hasText: `half-${name}` });
    await expect(row.getByRole('alert')).toHaveText('The file is not complete: part of the image is missing. Download or copy it again.');
    await expect(row.getByRole('button', { name: 'Download' })).toBeDisabled();
  }
  const saved = readZip(await site.download(page.getByRole('button', { name: 'Download all' })));
  expect(saved.map(({ name }) => name)).toEqual(['photo.png', 'screen.png', 'IMG_0001.png', 'endless.png']);
  for (const file of saved) {
    const look = await looks.picture(file);
    expect([look.width, look.height], file.name).toEqual([WIDTH, HEIGHT]);
    expect(look.part({ x: 0, y: 0, width: WIDTH / 2 - 2, height: HEIGHT - 10 }), file.name).toLookLike(RED);
    expect(look.part({ x: WIDTH / 2 + 2, y: 0, width: WIDTH / 2 - 2, height: HEIGHT - 10 }), file.name).toLookLike(GREEN);
    expect(look.part({ x: 0, y: HEIGHT - 6, width: WIDTH, height: 6 }), file.name).toLookLike(BLUE);
  }
});

test('a large photo that lacks only a part of its last corner opens, as it does everywhere else', async ({ page, site, looks }) => {
  const [width, height] = [800, 640];
  const whole = jpeg('whole.jpg', width, height, (x, y) => grain(x >> 3, y >> 3));
  await site.open('/resize');
  // Some phones wrote their photos like that: the last three bytes are missing, and the two of the end.
  await site.give([whole, { name: 'short.jpg', bytes: whole.bytes.subarray(0, -5) }]);
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  const saved = readZip(await site.download(page.getByRole('button', { name: 'Download all' })));
  expect(saved.map(({ name }) => name)).toEqual(['whole.png', 'short.png']);
  const [all, short] = [await looks.picture(saved[0]!), await looks.picture(saved[1]!)];
  // The last block is 16 pixels wide and high, and its colors reach one pixel further.
  for (const part of [{ x: 0, y: 0, width, height: height - 17 }, { x: 0, y: height - 17, width: width - 17, height: 17 }]) {
    expect(short.part(part)).toLookLike(all.part(part), { within: 0 });
  }
});
