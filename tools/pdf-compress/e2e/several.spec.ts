import { expect, grain, jpeg, pdf, png, rawPages, rawPdf, readPdf, readZip, stream, test, textFile, type Page, type RawOptions, type TestFile } from '@jackofsome/e2e';

/** One page with this text, and 20 kB of an older one that was left in the file. Without that it takes less than 1 kB. */
const loose = (name: string, text: string, options?: RawOptions) => rawPdf(name, { ...rawPages([text]), 6: stream('Old '.repeat(5000)) }, options);
const locked = (name: string, text: string, user: string) => loose(name, text, { lock: { revision: 4, user } });
/** What was typed as the limit the last time, in thousands of bytes. */
const upTo = (kb: number) => ({ storage: { 'jackofsome:pdf-compress:form': JSON.stringify({ bytes: String(kb), unit: 'kb' }) } });

const row = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.locator('bdi').getByText(name, { exact: true }) });
const names = (page: Page) => page.getByRole('listitem').locator('bdi');
const all = (page: Page) => page.getByRole('button', { name: /^Download( all)?$/ });
const field = (page: Page) => page.getByRole('textbox', { name: 'File up to' });
const textsOf = (files: TestFile[]) => Promise.all(files.map(async (file) => (await readPdf(file)).pages.map(({ text }) => text).join()));

const SMALLER = 'Nothing was lost: the file was only packed more tightly.';
const GONE = 'The file could not be read. It may have been moved, deleted or changed since it was chosen. Choose it again.';
/** Where that is said of an archive. What floats over the list only leads there. */
const outdated = (page: Page) => page.locator('[role=status]').filter({ hasText: 'The file was made without your latest changes. Download it again.' });

test('several PDFs dropped on the home page get under the limit, and come in one archive', async ({ page, site }) => {
  await site.open('/', upTo(10));
  // The last one is small enough as it is. Whoever sends off the archive should not have to notice that it is missing.
  const letter = await pdf('letter.pdf', ['Letter']);
  await site.drop([loose('Договор.pdf', 'Contract'), loose('annex.pdf', 'Annex'), letter]);
  await expect(page.getByRole('alert')).toContainText('What should we do with these 3 files?');
  await page.getByRole('button', { name: 'Compress PDF' }).click();
  await expect(page).toHaveTitle('Compress PDF · jackofsome');

  await expect(names(page)).toHaveText(['Договор.pdf', 'annex.pdf', 'letter.pdf']);
  await expect(row(page, 'Договор.pdf')).toContainText(/2\d kB.*1 page.*0\.\d kB.*-9\d%/s);
  await expect(row(page, 'annex.pdf')).toContainText(SMALLER);
  await expect(row(page, 'letter.pdf')).toContainText('The file is already small enough.');

  const archive = await site.download(page.getByRole('button', { name: 'Download all' }));
  expect(archive.name).toBe('documents.zip');
  const files = readZip(archive);
  expect(files.map(({ name }) => name)).toEqual(['Договор-small.pdf', 'annex-small.pdf', 'letter.pdf']);
  expect(files.every(({ bytes }) => bytes.length <= 10_000)).toBe(true);
  expect(files[2]!.bytes).toEqual(letter.bytes);
  expect(await textsOf(files)).toEqual(['Contract', 'Annex', 'Letter']);

  const alone = await site.download(page.getByRole('button', { name: 'Download: annex.pdf' }));
  expect(alone.name).toBe('annex-small.pdf');
  expect(await textsOf([alone])).toEqual(['Annex']);
});

test('what comes later takes nothing away from what is there', async ({ page, site }) => {
  site.expectError(/^console\.error: .*OpenError|^console\.error: Error: invalid/);
  await site.open('/pdf-compress', upTo(10));
  await site.drop(loose('contract.pdf', 'Contract'));
  await expect(page.getByText(SMALLER)).toBeVisible();

  // A screenshot that is still on the clipboard, while the cursor is where the limit goes.
  await field(page).focus();
  await site.paste(png('image.png', 40, 30));
  await expect(row(page, 'image.png').getByRole('alert')).toContainText('It cannot be opened as a PDF.');
  await expect(row(page, 'contract.pdf')).toContainText(SMALLER);
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue('10');

  await site.drop(loose('annex.pdf', 'Annex'), page.getByRole('main'));
  await site.pick([loose('plan.pdf', 'Plan'), loose('offer.pdf', 'Offer')], page.getByRole('button', { name: 'Add PDFs' }));
  await expect(names(page)).toHaveText(['contract.pdf', 'image.png', 'annex.pdf', 'plan.pdf', 'offer.pdf']);
  const files = readZip(await site.download(page.getByRole('button', { name: 'Download all' })));
  expect(await textsOf(files)).toEqual(['Contract', 'Annex', 'Plan', 'Offer']);
});

test('"Another file" comes in place of the one that is open, and several make a list', async ({ page, site }) => {
  await site.open('/pdf-compress', upTo(10));
  await site.drop(loose('contract.pdf', 'Contract'));
  const another = page.getByRole('button', { name: 'Another file' });
  await site.pick(loose('annex.pdf', 'Annex'), another);
  await expect(page.getByText('annex.pdf', { exact: true })).toBeVisible();
  await expect(page.getByText('contract.pdf')).toHaveCount(0);
  await expect(page.getByRole('listitem')).toHaveCount(0);
  expect(await textsOf([await site.download(all(page))])).toEqual(['Annex']);

  await site.pick([loose('plan.pdf', 'Plan'), loose('offer.pdf', 'Offer')], another);
  await expect(names(page)).toHaveText(['plan.pdf', 'offer.pdf']);
});

test('what is wrong with a file is said in its own row, and the others go on', async ({ page, site }) => {
  site.expectError(/^console\.error: /);
  await site.open('/pdf-compress', upTo(10));
  await site.drop([
    loose('first.pdf', 'First'), textFile('damaged.pdf', '%PDF-1.7 and nothing more'), textFile('form.docx', 'PK'),
    locked('locked.pdf', 'Locked', 'secret'), rawPdf('empty.pdf', rawPages([])), loose('last.pdf', 'Last'),
  ]);
  await expect(row(page, 'last.pdf')).toContainText(SMALLER);
  await expect(row(page, 'first.pdf')).toContainText(SMALLER);
  await expect(row(page, 'damaged.pdf').getByRole('alert')).toContainText('It cannot be opened as a PDF.');
  await expect(row(page, 'form.docx').getByRole('alert')).toHaveText('This is a Word file. Save it as a PDF and add it again.');
  await expect(row(page, 'locked.pdf')).toContainText('This file is password protected');
  await expect(row(page, 'empty.pdf').getByRole('alert')).toContainText('No pages were found in this PDF.');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const files = readZip(await site.download(all(page)));
  expect(files.map(({ name }) => name)).toEqual(['first-small.pdf', 'last-small.pdf']);
});

test('what to know of a new file stands in the row of that file', async ({ page, site }) => {
  const signed = rawPdf('signed.pdf', {
    ...rawPages(['Signed'], '/Annots [6 0 R]'),
    1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /SigFlags 3 /Fields [6 0 R] >> >>',
    6: '<< /Type /Annot /Subtype /Widget /FT /Sig /T (Signature) /Rect [0 0 0 0] /P 4 0 R /V 7 0 R >>',
    7: '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 10 20 10] /Contents <30> >>',
    8: stream('Old '.repeat(5000)),
  });
  // What a drawing program keeps for itself, packed so that it gets no smaller.
  const own = Uint8Array.from({ length: 20_000 }, (_, at) => Math.imul((at + 1) * (at + 7), 0x9e3779b1) >>> 24);
  const drawing = rawPdf('drawing.pdf', { ...rawPages(['Drawing'], '/PieceInfo << /Illustrator << /Private 6 0 R >> >>'), 6: stream(own) });
  await site.open('/pdf-compress', upTo(10));
  await site.drop([loose('plain.pdf', 'Plain'), signed, drawing]);
  const [signature, copy] = ['This file has a digital signature.', 'The program that made this file keeps its own copy in it'];
  await expect(row(page, 'signed.pdf')).toContainText(signature);
  await expect(row(page, 'drawing.pdf')).toContainText(copy);
  await expect(page.getByText(signature)).toHaveCount(1);
  await expect(page.getByText(copy)).toHaveCount(1);
});

test('a password is asked for in the row of its file, when the person wants to type it', async ({ page, site }) => {
  await site.open('/pdf-compress', upTo(10));
  await site.drop([locked('one.pdf', 'One', 'first'), loose('open.pdf', 'Open'), locked('two.pdf', 'Two', 'second')]);
  await expect(row(page, 'open.pdf')).toContainText(SMALLER);

  await page.getByRole('button', { name: 'Enter password: one.pdf' }).click();
  const dialog = page.getByRole('dialog', { name: 'This file is password protected' });
  await expect(dialog).toContainText('one.pdf');
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('second');
  await password.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('Wrong password. Try again.');
  await password.fill('first');
  await password.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(row(page, 'one.pdf')).toContainText('The downloaded file will not have a password.');

  // Whoever does not know it now can go on without it.
  await page.getByRole('button', { name: 'Enter password: two.pdf' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(page, 'two.pdf')).toContainText('This file is password protected');
  await expect(row(page, 'open.pdf')).toContainText(SMALLER);
  const files = readZip(await site.download(all(page)));
  expect(files.map(({ name }) => name)).toEqual(['one-small.pdf', 'open-small.pdf']);
  expect(await textsOf(files)).toEqual(['One', 'Open']);
});

test('a file that comes while a password is being typed does not take the dialog away', async ({ page, site }) => {
  await site.open('/pdf-compress', upTo(10));
  await site.drop(locked('locked.pdf', 'Locked', 'secret'));
  const password = page.getByLabel('Password', { exact: true });
  await password.pressSequentially('sec');
  await site.drop(loose('open.pdf', 'Open'), page.getByRole('dialog'));
  await expect(names(page)).toHaveText(['locked.pdf', 'open.pdf']);
  await expect(password).toHaveValue('sec');
  await expect(password).toBeFocused();

  await password.pressSequentially('ret');
  await password.press('Enter');
  await expect(row(page, 'locked.pdf')).toContainText(SMALLER);
  await expect(row(page, 'open.pdf')).toContainText(SMALLER);
});

test('a file that never comes holds up nobody once it is taken off the list', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/pdf-compress', upTo(10));
  // As if it first had to come from iCloud, without a connection.
  await site.holdNextFile();
  await site.drop([loose('far.pdf', 'Far'), loose('here.pdf', 'Here')]);
  await expect(row(page, 'far.pdf')).toContainText('Opening…');
  await expect(row(page, 'here.pdf')).toContainText('Waiting…');
  await page.getByRole('button', { name: 'Remove: far.pdf' }).click();
  await expect(names(page)).toHaveText(['here.pdf']);
  await expect(row(page, 'here.pdf')).toContainText(SMALLER);

  // With nothing left in the list it is as at the start. This button has come to the place of the other one, and pressed
  // sooner, it is a double click.
  await page.clock.runFor(600);
  await page.getByRole('button', { name: 'Remove: here.pdf' }).click();
  await expect(page.getByText('Drop PDFs here')).toBeVisible();
});

test('a new limit is one for every file, and until each fits it nothing is handed over', async ({ page, site }) => {
  await site.open('/pdf-compress', { storage: { 'jackofsome:pdf-compress:form': '{"bytes":"","unit":"kb"}' } });
  await site.drop([loose('contract.pdf', 'Contract'), loose('annex.pdf', 'Annex')]);
  await expect(page.getByText('Type the largest size each file may have.')).toBeVisible();
  await expect(all(page)).toBeDisabled();

  await field(page).fill('10');
  await expect(page.getByText(SMALLER)).toHaveCount(2);
  await expect(page.getByText('Type the largest size each file may have.')).toHaveCount(0);
  await expect(all(page)).toBeEnabled();

  await field(page).fill('30');
  await expect(all(page)).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Download: annex.pdf' })).toBeDisabled();
  await expect(page.getByText('The file is already small enough.')).toHaveCount(2);
});

test('what was made of a file stays when the file itself is gone', async ({ page, site, browserName }) => {
  site.expectError(/^console\.error: Error: unreadable/);
  // Safari notes it in the console by itself when a file is not there.
  if (browserName === 'webkit') site.expectError(/^console\.error: Failed to load resource/);
  await site.open('/pdf-compress', upTo(10));
  const takeAway = await site.giveFromDisk([loose('contract.pdf', 'Contract'), loose('annex.pdf', 'Annex')]);
  await expect(page.getByText(SMALLER)).toHaveCount(2);
  await takeAway('contract.pdf');

  await field(page).fill('9');
  await expect(row(page, 'contract.pdf').getByRole('alert')).toHaveText(GONE);
  await expect(row(page, 'contract.pdf')).toContainText('This was made with the previous settings.');
  await expect(row(page, 'annex.pdf')).toContainText(SMALLER);
  const kept = await site.download(page.getByRole('button', { name: 'Download: contract.pdf' }));
  expect(await textsOf([kept])).toEqual(['Contract']);
  // What was made for another limit would pass for a file that keeps this one.
  const saved = await site.download(all(page));
  expect(saved.name).toBe('annex-small.pdf');
});

test('a file that was to stay as it is, but is gone by now, is not missing without a word', async ({ page, site, browserName }) => {
  if (browserName === 'webkit') site.expectError(/^console\.error: Failed to load resource/);
  await site.open('/pdf-compress', upTo(10));
  const takeAway = await site.giveFromDisk([loose('contract.pdf', 'Contract'), await pdf('letter.pdf', ['Letter']), loose('annex.pdf', 'Annex')]);
  await expect(row(page, 'letter.pdf')).toContainText('The file is already small enough.');
  await expect(page.getByText(SMALLER)).toHaveCount(2);
  await takeAway('letter.pdf');

  const files = readZip(await site.download(all(page)));
  expect(files.map(({ name }) => name)).toEqual(['contract-small.pdf', 'annex-small.pdf']);
  await expect(row(page, 'letter.pdf').getByRole('alert')).toHaveText(GONE);
  // The person has changed nothing.
  await expect(all(page)).toBeEnabled();
  await expect(outdated(page)).toHaveCount(0);
});

test('whoever changes the list while the archive is put together hears that it is without that', async ({ page, site }) => {
  await site.open('/pdf-compress', upTo(10));
  await site.drop([loose('contract.pdf', 'Contract'), loose('annex.pdf', 'Annex'), loose('plan.pdf', 'Plan')]);
  await expect(page.getByText(SMALLER)).toHaveCount(3);
  // From here on nothing but the archive reads the files.
  const letGo = await site.holdNextFile();
  const first = await site.download(async () => {
    await all(page).click();
    await page.getByRole('button', { name: 'Remove: annex.pdf' }).click();
    await letGo();
  });
  expect(readZip(first).map(({ name }) => name)).toEqual(['contract-small.pdf', 'annex-small.pdf', 'plan-small.pdf']);
  await expect(outdated(page)).toBeVisible();

  const second = await site.download(all(page));
  expect(readZip(second).map(({ name }) => name)).toEqual(['contract-small.pdf', 'plan-small.pdf']);
  await expect(outdated(page)).toHaveCount(0);
});

test('a browser that withholds what it draws holds up only the files with pictures, until it is allowed', async ({ page, site }) => {
  site.expectError(/^console\.error: Error: The browser hands back other pixels/);
  await site.open('/pdf-compress', upTo(200));
  // As Firefox does where it is strict: until the person allows it, the page reads something else than what it drew.
  await page.evaluate(() => {
    const { getImageData } = CanvasRenderingContext2D.prototype;
    CanvasRenderingContext2D.prototype.getImageData = (_x, _y, width, height) => new ImageData(width, height);
    addEventListener('allowed', () => Object.assign(CanvasRenderingContext2D.prototype, { getImageData }));
  });
  const photo = jpeg('photo.jpg', 800, 600, grain, { quality: 0.95 });
  const scan = await pdf('scan.pdf', [{ draw: async (paper, { doc }) => paper.drawImage(await doc.embedJpg(photo.bytes), { width: 500, height: 375 }) }]);
  await site.drop([scan, rawPdf('contract.pdf', { ...rawPages(['Contract']), 6: stream('Old '.repeat(100_000)) })]);
  await expect(page.getByRole('alert')).toContainText('This browser does not let the site read back what it has drawn.');
  await expect(row(page, 'contract.pdf')).toContainText(SMALLER);
  await expect(row(page, 'scan.pdf')).toContainText('Waiting…');

  await page.evaluate(() => dispatchEvent(new Event('allowed')));
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(row(page, 'scan.pdf')).toContainText('1 picture was saved again, smaller.');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(readZip(await site.download(all(page))).map(({ name }) => name)).toEqual(['scan-small.pdf', 'contract-small.pdf']);
});

test('the PDFs in a folder are taken as well', async ({ page, site, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium lets a test bring a folder in');
  await site.open('/pdf-compress', upTo(10));
  await site.dropFolder('Contracts', [loose('2.pdf', 'Second'), loose('10/annex.pdf', 'Annex'), loose('1.pdf', 'First'), textFile('10/letter.docx', 'A letter')]);
  await expect(names(page)).toHaveText(['1.pdf', '2.pdf', 'annex.pdf']);
  await expect(page.getByText('This tool cannot open letter.docx, so it was left out.')).toBeVisible();
  expect(await textsOf(readZip(await site.download(all(page))))).toEqual(['First', 'Second', 'Annex']);
});

test('without a mouse nobody is left on nothing', async ({ page, site }) => {
  await page.clock.install();
  await site.putMouseAway();
  await site.open('/pdf-compress', upTo(10));
  await site.give([locked('one.pdf', 'One', 'first'), locked('two.pdf', 'Two', 'second'), loose('three.pdf', 'Three')]);
  const enter = (name: string) => page.getByRole('button', { name: `Enter password: ${name}` });
  await site.tabTo(enter('one.pdf'));
  await page.keyboard.press('Enter');
  await page.keyboard.type('first');
  await page.keyboard.press('Enter');
  // The next one that is locked is likely to be wanted next.
  await expect(enter('two.pdf')).toBeFocused();
  await page.clock.runFor(600);
  await page.keyboard.press('Enter');
  await page.keyboard.type('second');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Add PDFs' })).toBeFocused();
  await expect(page.getByText(SMALLER)).toHaveCount(3);

  await site.tabTo(page.getByRole('button', { name: 'Remove: two.pdf' }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Remove: three.pdf' })).toBeFocused();
});

test('everyone can use the list', { tag: '@accessibility' }, async ({ page, site }) => {
  site.expectError(/^console\.error: /);
  await site.open('/pdf-compress', upTo(10));
  await site.drop([loose('contract.pdf', 'Contract'), locked('locked.pdf', 'Locked', 'secret'), textFile('damaged.pdf', '%PDF-1.7'), await pdf('letter.pdf', ['Letter'])]);
  await expect(all(page)).toBeEnabled();
  await site.expectAccessible();
});
