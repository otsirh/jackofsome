import { expect, png, readZip, test, textFile, type Look, type Page, type Site, type TestFile } from '@jackofsome/e2e';

const [RED, GREEN, BLUE] = ['#c03030', '#30a050', '#3050c0'];
const START = 'data:image/svg+xml;base64,';

const svg = (content: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20">${content}</svg>`;
const inBase64 = (content: string | Uint8Array) => Buffer.from(content).toString('base64');
const image = (address: string) => `<image width="40" height="20" href="${address}"/>`;
/** The left half is red, and the right one green. */
const halves = `<rect width="20" height="20" fill="${RED}"/><rect x="20" width="20" height="20" fill="${GREEN}"/>`;
const photo = image(`data:image/png;base64,${inBase64(png('photo.png', 40, 20, (x) => (x < 20 ? RED : GREEN)).bytes)}`);
/** Where what lies on it is missing, this is to be seen. */
const blue = `<rect width="40" height="20" fill="${BLUE}"/>`;

/**
 * Has the browser say that a drawing is loaded before the pictures in it are there, as Safari 18.2 does. They come one by one,
 * in the order in which they are asked for, and for one in another picture that is when the other one has come.
 */
function bringPicturesLate(start: string): void {
  const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
  const { drawImage } = CanvasRenderingContext2D.prototype;
  /** What there is to see of a drawing before all is there: the next one is that with the pictures of one more level in it. */
  const before = new WeakMap<object, HTMLImageElement[]>();
  let turn = Promise.resolve();

  const upTo = (level: number, address: string): string => (!address.startsWith(start) ? address : start + btoa(atob(address.slice(start.length))
    .replace(/<image\b[^>]* href="([^"]*)"[^>]*>/g, (tag, inner: string) => (level === 0 ? '' : tag.replace(inner, () => upTo(level - 1, inner))))));
  const load = (address: string) => new Promise<HTMLImageElement>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    source.set!.call(image, address);
  });

  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    ...source,
    set(this: HTMLImageElement, address: string) {
      const steps = [upTo(0, address)];
      while (steps.at(-1) !== address) steps.push(upTo(steps.length, address));
      const comeNext = (rest: HTMLImageElement[]) => {
        if (rest.length === 0) return;
        turn = turn.then(() => new Promise((resolve) => setTimeout(resolve, 20))).then(() => (rest.shift(), comeNext(rest)));
      };
      void Promise.all(steps.slice(0, -1).map(load)).then((images) => {
        before.set(this, images);
        this.addEventListener('load', () => comeNext(images), { once: true });
        source.set!.call(this, address);
      });
    },
  });
  CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, image: CanvasImageSource, ...place: number[]) {
    (drawImage as (...args: unknown[]) => void).call(this, before.get(image)?.[0] ?? image, ...place);
  };
}

/** Opens the tool in such a browser and gives it the files, which are to become pictures of 440 by 220. */
async function giveLate(page: Page, site: Site, files: TestFile[]): Promise<void> {
  await page.addInitScript(bringPicturesLate, START);
  await site.open('/resize');
  await site.giveFromDisk(files);
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  await page.getByLabel('Longest side up to').fill('440');
}

function expectHalves(look: Look, name: string): void {
  expect(look.at(100, 110), name).toBeColor(RED);
  expect(look.at(340, 110), name).toBeColor(GREEN);
}

test('a drawing is not refused because the browser calls it loaded before there is anything to see', async ({ page, site, looks }) => {
  site.expectError(/^console\.error: Error: blank$/);
  const drawings = [
    textFile('plain.svg', svg(halves)),
    textFile('photo.svg', svg(blue + photo)),
    textFile('drawing-with-photo.svg', svg(blue + image(START + inBase64(svg(image(START + inBase64(svg(photo)))))))),
  ];
  await giveLate(page, site, [textFile('empty.svg', svg('<defs/>')), ...drawings]);
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
  await expect(row('empty.svg').getByRole('alert')).toHaveText('There is nothing to see in this drawing.');
  for (const { name } of drawings) await expect(row(name).getByText('440 × 220'), name).toBeVisible();
  for (const file of readZip(await site.download(page.getByRole('button', { name: 'Download all' })))) expectHalves(await looks.picture(file), file.name);
});

// Safari itself was not seen to lose it: the photo was there in five of five such drawings in 16.4, 17.4, 18.0 and 18.2.
test('a drawing that is too long to be put into another one does not lose its photo there either', async ({ page, site, looks }) => {
  const long = textFile('long.svg', svg(`${blue}${photo}<desc>${'A word or two. '.repeat(1_200_000)}</desc>`));
  await giveLate(page, site, [long]);
  expectHalves(await looks.picture(await site.download(page.getByRole('button', { name: /^Download/ }))), long.name);
});
