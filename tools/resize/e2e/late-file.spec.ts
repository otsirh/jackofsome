import { expect, png, readZip, test, type Page } from '@jackofsome/e2e';

const LATE = 'The file has not arrived yet. It may still be on its way from the cloud or from another computer. We will go on with it as soon as it is here.';
const row = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('an image that does not arrive lets the others go first after ten seconds, and has its turn once it is here', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/resize');
  const letCome = await site.holdFile('far.png');
  await site.drop([png('far.png', 300, 200), png('here.png', 120, 80)]);
  await expect(row(page, 'far.png')).toContainText('Working…');
  await expect(row(page, 'here.png')).toContainText('Waiting…');
  await page.clock.runFor(10_000);
  await expect(row(page, 'far.png')).toContainText(LATE);
  // Nobody has to wait for it to have the others.
  expect((await site.download(button(page, 'Download all'))).name).toBe('here.jpg');

  await letCome();
  await expect(button(page, 'Download: far.png')).toBeEnabled();
  await expect(page.getByText(LATE)).toHaveCount(0);
  const images = readZip(await site.download(button(page, 'Download all')));
  expect(images.map(({ name }) => name)).toEqual(['far.jpg', 'here.jpg']);
});

test('one that arrives in the very moment in which it is called late has its turn all the same', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/resize');
  await page.evaluate(() => {
    const { arrayBuffer } = Blob.prototype;
    const { setInterval } = window;
    let seconds = 0;
    let come = () => {};
    const here = new Promise<ArrayBuffer>((resolve) => (come = () => resolve(new ArrayBuffer(1))));
    Blob.prototype.arrayBuffer = function () {
      return this.size === 1 && seconds < 10 ? here : arrayBuffer.call(this);
    };
    window.setInterval = ((count: () => void, every: number) => setInterval(() => {
      count();
      if (every === 1000 && ++seconds === 10) come();
    }, every)) as typeof window.setInterval;
  });
  await site.drop([png('far.png', 300, 200), png('here.png', 120, 80)]);
  await expect(row(page, 'far.png')).toContainText('Working…');
  await page.clock.runFor(10_000);
  await expect(button(page, 'Download: far.png')).toBeEnabled();
  await expect(button(page, 'Download: here.png')).toBeEnabled();
});

test('of many that do not arrive only the first is waited for that long, and what is worked on is not pushed aside when one comes', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/resize');
  const letCome = [await site.holdFile('one.png'), await site.holdFile('two.png')];
  const finish = await site.holdFile('large.png', { begun: true });
  await site.drop(['one.png', 'two.png', 'large.png', 'last.png'].map((name) => png(name, 120, 80)));
  await expect(row(page, 'one.png')).toContainText('Working…');
  await page.clock.runFor(10_000);
  await expect(row(page, 'two.png')).toContainText('Working…');
  await page.clock.runFor(1000);
  await expect(page.getByText(LATE)).toHaveCount(2);
  await expect(row(page, 'large.png')).toContainText('Working…');

  for (const come of letCome) await come();
  await expect(row(page, 'one.png')).toContainText('Waiting…');
  await expect(row(page, 'two.png')).toContainText('Waiting…');
  await expect(row(page, 'large.png')).toContainText('Working…');
  await finish();
  await expect(button(page, 'Download all')).toBeEnabled();
  await expect(row(page, 'last.png').getByRole('button', { name: /^Download/ })).toBeEnabled();
});
