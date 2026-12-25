import { expect, jpeg, pdf, test, textFile, type Page, type TestFile } from '@jackofsome/e2e';

const contract = await pdf('contract.pdf', ['Contract']);
const photo = jpeg('photo.jpg', 40, 30);
/** The same file under another name. What the system says about it goes by the name too, so it is just as wrong. */
const called = (name: string, { bytes }: TestFile): TestFile => ({ name, bytes });

const pages = (page: Page) => page.getByRole('listitem').getByRole('button', { name: /^Page \d+\. / });

test('a file is opened for what it is, whatever it is called', async ({ page, site }) => {
  await site.open('/');
  await site.drop([called('scan', contract), called('photo.pdf', photo)]);
  await expect(page).toHaveTitle('Organize PDF pages · jackofsome');
  await expect(pages(page)).toHaveCount(2);

  await site.open('/');
  await site.drop(called('contract.docx', contract));
  await page.getByRole('alert').getByRole('button', { name: 'Organize PDF pages' }).click();
  await expect(pages(page)).toHaveAccessibleName('Page 1. contract.docx');
});

test('a photo without an extension is saved as a photo', async ({ page, site }) => {
  await site.open('/');
  await site.drop(called('IMG_0042', photo));
  await page.getByRole('alert').getByRole('button', { name: 'Mark up an image' }).click();
  const saved = await site.download(page.getByRole('button', { name: 'Download' }));
  // Every other picture becomes a PNG, which would be many times as heavy.
  expect(saved.name).toBe('IMG_0042-marked.jpg');
});

test('the file picker hides nothing, and any text can be chosen', async ({ page, site }) => {
  await site.open('/');
  await expect(page.locator('input[type=file]')).not.toHaveAttribute('accept');
  await site.pick(textFile('README', 'Read me first'), page.getByRole('button', { name: 'Choose files' }));
  await expect(page).toHaveTitle('Compare texts · jackofsome');
  await expect(page.getByRole('textbox', { name: 'Old version' })).toHaveValue('Read me first');
});

test('a file that no tool opens comes with advice, and is named if there are others', async ({ page, site }) => {
  await site.open('/');
  const answer = page.getByRole('alert');
  await site.drop(textFile('budget.xlsx', 'x'));
  await expect(answer).toHaveText('There is no tool for this kind of file yet. Open it in the program it was made with, save it as a PDF and drop it again.');

  const name = `${'scanned_'.repeat(20)}.tiff`;
  await site.drop([photo, textFile(name, 'x')]);
  await expect(answer).toHaveText(`${name}: There is no tool for this kind of image yet. Open it in another program, save it as a PDF, JPG or PNG and drop it again.`);
  // However long the name, the page stays as wide as the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

/** The next file is not read until `letGo`, as when it first has to come from iCloud or a network drive. */
function holdNextFile(page: Page) {
  return page.evaluateHandle(() => {
    const { arrayBuffer } = Blob.prototype;
    let open = () => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    const read = new Promise<void>((done) => {
      Blob.prototype.arrayBuffer = async function () {
        Blob.prototype.arrayBuffer = arrayBuffer;
        await gate;
        const bytes = await arrayBuffer.call(this);
        done();
        return bytes;
      };
    });
    return {
      /** Done when the page has read the file, and has drawn whatever it made of it. */
      async letGo() {
        open();
        await read;
        await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
      },
    };
  });
}

test('what was dropped last counts, however long the file before it takes', async ({ page, site }) => {
  await site.open('/');
  const first = await holdNextFile(page);
  await site.drop(contract);
  await expect(page.getByText('Loading…')).toBeVisible();
  await site.drop(photo);
  await expect(page.getByRole('alert')).toContainText('What should we do with photo.jpg?');
  await expect(page.getByText('Drop files here')).toBeVisible();

  await first.evaluate(({ letGo }) => letGo());
  await expect(page.getByRole('alert')).toContainText('What should we do with photo.jpg?');
});

test('a file that is read late does not take the person away from another tool', async ({ page, site }) => {
  await site.open('/');
  const file = await holdNextFile(page);
  await site.drop(textFile('notes.txt', 'a'));
  await page.getByRole('link', { name: 'Resize and convert images' }).click();
  await expect(page).toHaveTitle('Resize and convert images · jackofsome');

  await file.evaluate(({ letGo }) => letGo());
  await expect(page).toHaveTitle('Resize and convert images · jackofsome');
});
