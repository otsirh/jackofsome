import {
  ageBrowser, beInsideAnApp, beOnAPhone, brokenStencil, expect, grain, heic, HEIC_DECODER, holdFiles, jpeg, loseFiles, outsideFont, pdf, png,
  rawPages, rawPdf, scriptedForm, stream, sumForm, test, textFile, TOOLS, withoutHeic, type Locator, type Page, type Site, type TestFile,
} from '@jackofsome/e2e';
import { AT_WORK, storage, WITH_LESS } from './atWork.ts';

// A small phone. It is also what is left of a window 1280 pixels wide for a person who enlarges the page to 400 %.
test.use({ viewport: { width: 320, height: 568 } });
test.skip(({ isMobile }) => isMobile, 'It has the engine of Safari, and that one has had its turn');
test.beforeEach(() => test.slow());

/** Without a space in it, where it could be broken. */
const LONG = 'Vertrag_'.repeat(12);
const photo = png('photo.png', 600, 400, '#ffffff');
const unknown = (name: string): TestFile => ({ name, bytes: Uint8Array.of(0, 1, 2) });
const svg = (name: string, content: string) => textFile(`${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400">${content}</svg>`);
/** Its letters are in a font that nobody has. They are white, so that nobody takes them for a signature. */
const words = `<rect width="600" height="400" fill="#fff"/><text y="99" fill="#fff" font-family="${LONG}">Text</text>`;
/** With a picture in it that is in another file as well, and it moves. */
const drawing = svg(LONG, `${words}<image width="60" height="40" href="photo.jpg"/><animate attributeName="opacity" to="1" dur="1s"/>`);
/** Signed, locked, not complete, a portfolio with another file in it, with a field that a script would work out and one for a password: there is something to say about each. */
const contract = rawPdf(`${LONG}.pdf`, {
  ...rawPages(['Maria Petrova', 'Signed by Maria Petrova']),
  1: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R 21 0 R 24 0 R] /CO [21 0 R] /SigFlags 3 /DA (/Helv 12 Tf 0 g) >>
    /Collection << /Type /Collection >> /Names << /EmbeddedFiles << /Names [(1) << /F (${LONG}.xml) /EF << /F 23 0 R >> >>] >> >> >>`,
  2: '<< /Type /Pages /Kids [4 0 R 6 0 R 99 0 R] /Count 3 >>',
  4: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents 5 0 R /Annots [20 0 R 21 0 R 24 0 R] >>',
  20: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Sig /T (signature) /Rect [60 100 260 150] /V 22 0 R >>',
  21: `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T (total_${LONG}) /Rect [60 300 260 320] >>`,
  22: '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 0 0 0] /Contents <00> >>',
  23: stream('<total>1200.00</total>'),
  24: `<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /Ff ${1 << 13} /T (password) /Rect [60 260 260 280] >>`,
}, { lock: { revision: 4, user: 'secret' } });
/** On its second page is something that cannot be shown. */
const damaged = rawPdf('plan.pdf', {
  ...rawPages(['Plan', '']),
  3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> /XObject << /Stencil 30 0 R >> >>',
  7: stream('q 200 0 0 100 60 542 cm /Stencil Do Q'),
  30: brokenStencil(),
});
/** A double page that was cut in two. Each half carries all of it. */
const half = (left: number) => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1190 842] /CropBox [${left} 0 ${left + 595} 842] /Resources 3 0 R /Contents 5 0 R >>`;
const spread = rawPdf('spread.pdf', { ...rawPages(['Left', 'Right']), 4: half(0), 6: half(595) });

/** How it begins, what is said of a file that does not arrive. */
const LATE = 'The file has not arrived yet.';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const said = (page: Page) => page.getByRole('alert');
/** What is to be done next, after a click that has begun something. */
const asked = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

/** What there is to say about the drawing. */
async function expectNotes(place: Page | Locator): Promise<void> {
  await expect(place.getByText('Some pictures in this drawing are in other files')).toBeVisible();
  await expect(place.getByText('This browser does not have the font')).toBeVisible();
}

/** Opens the contract. */
async function unlock(page: Page): Promise<void> {
  await page.getByLabel('Password', { exact: true }).fill('secret');
  await button(page, 'Open').click();
  await expect(page.getByText('This PDF is not complete')).toBeVisible();
}

const WALKS: Record<string, (page: Page, site: Site) => Promise<void>> = {
  async annotate(page, site) {
    site.expectError(/^console\.error: Error: not allowed$/);
    await page.addInitScript(() => {
      navigator.clipboard.read = async () => [];
      navigator.clipboard.write = () => Promise.reject(new Error('not allowed'));
    });
    await site.open('/annotate');
    await button(page, 'Paste').click();
    await expect(said(page)).toContainText('There is no copied image');
    await site.expectToFit('nothing to paste');

    // The longest hint is for whoever points with a finger, and to hide something on an image that goes on below the window.
    await site.drop(png('long.png', 600, 2400, '#ffffff'));
    await button(page, 'Hide').click();
    const hint = page.locator('.hint');
    for (const type of ['pointerdown', 'pointerup']) await hint.dispatchEvent(type, { pointerType: 'touch', pointerId: 9, isPrimary: true, bubbles: true });
    await expect(hint).toContainText('Two fingers move the image.');
    await site.expectToFit('an image higher than the window, for a finger');

    await site.drop([drawing, photo], page.locator('main'));
    const canvas = page.locator('canvas');
    // The image before is there until this one is, which begins with the arrow.
    await expect(button(page, 'Arrow')).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas).toBeVisible();
    await site.clickAt(canvas, [50, 50], 600);
    await expect(asked(page, 'Now click what the arrow should point at.')).toBeVisible();
    await site.expectToFit('what is to be done after the beginning of an arrow');
    await button(page, 'Box').click();
    await site.clickAt(canvas, [50, 50], 600);
    await expect(asked(page, 'Now click the opposite corner.')).toBeVisible();
    await site.expectToFit('what is to be done after the first corner of a box');
    await button(page, 'Crop').click();
    await site.drag(canvas, [20, 20], [580, 380], 600);
    await button(page, 'Box').click();
    await site.drag(canvas, [50, 50], [300, 200], 560);
    await button(page, 'Copy').click();
    await expect(said(page).last()).toContainText('The browser did not allow copying.');
    await expectNotes(page);
    await expect(page.getByText('An animation becomes a still image.')).toBeVisible();
    // Its hint is the longest.
    await button(page, 'Hide').click();
    await site.expectToFit('a drawing that moves and lacks a picture, is cropped, has a mark and could not be copied, and another image that was left out');
    await button(page, 'Text').click();
    await site.clickAt(canvas, [100, 100], 560);
    await page.keyboard.insertText(`${LONG} `.repeat(60));
    await expect(said(page).filter({ hasText: 'The text is too long for the image' })).toBeVisible();
    await site.expectToFit('a text that is too long for the image');
    // As in a browser that lets no site read what it has drawn, unless the person allows it.
    await page.evaluate(() => void (CanvasRenderingContext2D.prototype.getImageData = (_x, _y, width, height) => new ImageData(width, height)));
    await button(page, 'Download').click();
    await expect(said(page).last()).toContainText('This browser does not let the site read back what it has drawn.');
    await site.expectToFit('an image that the browser withholds');
  },

  async diff(page, site) {
    await site.open('/diff');
    await site.drop(unknown(`${LONG}.txt`), page.locator('.text-pane').first());
    await expect(said(page)).toHaveText('This is not a text file.');
    await site.expectToFit('no text yet, but a file that is none');

    const lines = Array.from({ length: 30 }, (_, index) => `Line ${index + 1}`);
    await page.getByRole('textbox').first().fill(lines.join('\n'));
    await page.getByRole('textbox').last().fill(lines.toSpliced(4, 2, LONG, 'A line', 'One more').join('\n'));
    await expect(page.getByRole('button', { name: /^Show \d+ more unchanged lines$/ })).toBeVisible();
    await site.expectToFit('one column');
    await button(page, 'Side by side').click();
    await site.expectToFit('side by side');

    // What nobody can see is named below its line, and letters in one or in two pieces are mentioned above them all.
    await page.getByRole('textbox').first().fill(`${LONG} caf\u00e9`);
    await page.getByRole('textbox').last().fill(`${LONG}\u200b\u00a0cafe\u0301`);
    await expect(page.getByRole('note')).toBeVisible();
    await expect(page.getByText('are stored differently in the two versions')).toBeVisible();
    await site.expectToFit('characters that nobody can see, and an accent on its own');

    // All that there is to say about two files, also in the languages with the longest words.
    await site.drop(textFile('new.txt', `\ufeff${LONG}\r\nЦена\r\n5\r\n`), page.locator('.text-pane').last());
    await site.drop({ name: 'old.txt', bytes: Uint8Array.of(...Buffer.from(LONG), 0x0a, 0xd6, 0xe5, 0xed, 0xe0, 0x0a) }, page.locator('.text-pane').first());
    await expect(page.getByText('The line endings differ too')).toBeVisible();
    await expect(page.getByText('starts with a byte order mark')).toBeVisible();
    await expect(page.getByText('was read as Windows-1251')).toBeVisible();
    for (const lang of ['en', 'de', 'ru'] as const) {
      await site.chooseLanguage(lang);
      await site.expectToFit(`what is said about two files, in ${lang}`);
    }
  },

  async json(page, site) {
    await page.clock.install();
    await site.open('/json');
    await site.drop(unknown('data.json'), page.locator('.text-pane'));
    await expect(said(page)).toHaveText('This is not a text file.');
    await site.expectToFit('no text yet, but a file that is none');

    await page.getByRole('textbox').fill(`{"${LONG}": {"${LONG}": 1, "twice": 2, "twice": ["${LONG}"]}}`);
    await button(page, `${LONG}: 1`).click();
    await site.expectToFit('the tree, with a selected row and keys that are there twice');
    await button(page, 'twice: 2').click();
    await expect(page.getByText('This row has no path')).toBeVisible();
    await site.expectToFit('a selected row that no path leads to');
    await page.getByRole('textbox').fill(`{"id": "${LONG}${'\u200b\u2060'.repeat(20)}"}`);
    await expect(page.locator('[data-code]')).toBeVisible();
    await site.expectToFit('a value with characters that nobody can see');
    await button(page, 'Formatted').click();
    await site.expectToFit('the formatted text');
    await page.getByRole('textbox').fill(JSON.stringify(LONG.repeat(600)));
    await expect(page.getByText('This is only the beginning of the text.')).toBeVisible();
    await site.expectToFit('the beginning of a long text');
    await page.getByRole('textbox').fill(`{"${LONG}": 1,}`);
    await expect(page.getByText('There is an extra comma after the last item.')).toBeVisible();
    await site.expectToFit('a mistake in the text');
    await page.getByRole('textbox').fill(`{"${LONG}":\u00a01}`);
    await expect(button(page, 'Replace with ordinary spaces')).toBeVisible();
    await site.expectToFit('a space of another kind');
    await page.getByRole('textbox').fill(`{"${LONG}": tru\u0435}`);
    await expect(page.getByText('but it is another character')).toBeVisible();
    await site.expectToFit('a letter that only looks right');
    await page.getByRole('textbox').fill(`\ufeff{"${LONG}": 1}`);
    await expect(page.getByText('At the start there is a byte order mark')).toBeVisible();
    for (const lang of ['de', 'ru', 'en'] as const) {
      await site.chooseLanguage(lang);
      await site.expectToFit(`a mark that nobody can see, in ${lang}`);
    }
    await button(page, 'Clear').click();
    await expect(page.getByText('Your earlier text is not lost.')).toBeVisible();
    await site.expectToFit('a text that can be brought back');
    await site.drop(textFile(`${LONG}.json`, `[${'1, '.repeat(400_000)}1]`), page.locator('.text-pane'));
    await expect(page.getByText('This text is too large to edit here')).toBeVisible();
    await site.expectToFit('a large text, of which the box has a part');
    await site.holdFile('late.json');
    await site.drop(textFile('late.json', '{}'), page.locator('.text-pane'));
    await expect(page.getByText('Opening…')).toBeVisible();
    await page.clock.runFor(10_000);
    await expect(page.getByText(LATE)).toBeVisible();
    await site.expectToFit('a file that has not arrived yet');
    await site.drop({ name: 'old.json', bytes: Uint8Array.of(...Buffer.from('{"city": "'), 0xd6, 0xe5, 0xed, 0xe0, 0x22, 0x7d) }, page.locator('.text-pane'));
    await expect(page.getByText('was read as Windows-1251')).toBeVisible();
    await site.expectToFit('a file in an old encoding');
  },

  async 'pdf-compress'(page, site) {
    site.expectError(/Error: invalid/);
    await page.clock.install();
    await site.open('/pdf-compress');
    await site.drop(unknown(`${LONG}.pdf`));
    await expect(said(page)).toContainText('It cannot be opened as a PDF.');
    await site.expectToFit('a file that does not open');

    await site.drop(contract);
    await unlock(page);
    const limit = page.getByRole('textbox', { name: 'File up to' });
    await limit.fill('1 5');
    await expect(said(page)).toContainText('This size cannot be read.');
    await site.expectToFit('a limit that cannot be read');
    await limit.fill('2 kB');
    await expect(page.getByText('Nothing was lost')).toBeVisible();
    await site.expectToFit('a smaller file');
    const scan = await pdf(`${LONG}.pdf`, [{
      draw: async (sheet, { doc }) => sheet.drawImage(await doc.embedJpg(jpeg('scan.jpg', 400, 300, grain).bytes), { x: 50, y: 100, width: 400, height: 300 }),
    }]);
    await site.holdFile('late.pdf');
    await site.drop([unknown('late.pdf'), unknown(`${LONG}.pdf`), contract, scan], page.locator('main'));
    await expect(page.getByText('Opening…')).toBeVisible();
    await page.clock.runFor(10_000);
    await expect(page.getByText(LATE)).toBeVisible();
    await expect(page.getByText('It cannot get down to 2 kB.')).toBeVisible();
    await expect(button(page, 'Download all')).toBeEnabled();
    await site.expectToFit('several files, of which one has not arrived, one does not open, one has a password and one does not get as small');
  },

  async 'pdf-pages'(page, site) {
    site.expectError(/Error: invalid/);
    site.expectError(/Error: word/);
    await page.clock.install();
    await site.open('/pdf-pages');
    await site.drop([unknown(`${LONG}.pdf`), textFile('letter.docx', 'A letter')]);
    await expect(page.getByRole('listitem')).toHaveCount(2);
    await site.expectToFit('files that do not open');

    // This stays, and stands above the pages later.
    await site.holdFile(`late_${LONG}.pdf`);
    await site.drop(unknown(`late_${LONG}.pdf`));
    await expect(page.getByText('Opening…')).toBeVisible();
    await page.clock.runFor(10_000);
    await expect(said(page)).toContainText(LATE);
    await site.expectToFit('a file that has not arrived yet');

    await site.drop(contract);
    await page.getByLabel('Password', { exact: true }).fill('wrong');
    await button(page, 'Open').click();
    await expect(said(page).last()).toHaveText('Wrong password. Try again.');
    await site.expectToFit('the question for a password');
    // Pressed sooner in the same place, it is a double click.
    await page.clock.runFor(600);
    await unlock(page);
    // With as many pages that some have a number of two figures.
    await site.drop([damaged, await pdf(`${LONG}.pdf`, Array(8).fill('Page')), drawing], page.locator('main'));
    await expect(page.getByText('Something on this page cannot be shown here.')).toBeVisible();
    await expectNotes(page);
    await page.getByRole('button', { name: 'Page 2. ' }).click();
    await expect(button(page, 'Keep only selected')).toBeEnabled();
    await expect(page.getByRole('checkbox', { name: 'Include in the new file' })).toBeVisible();
    await expect(button(page, 'Go on without it')).toBeVisible();
    await site.expectToFit('pages, of which one is selected and one cannot be shown whole, and what is to be said about their files');

    await site.open('/pdf-pages');
    await site.drop(spread);
    await button(page, 'Delete: Page 2').click();
    await button(page, 'Download PDF').click();
    await expect(said(page)).toContainText('still holds a part of a deleted page');
    await site.expectToFit('the question about a page that still carries another one');

    await site.open('/pdf-pages');
    await site.drop(sumForm(`${LONG}.pdf`));
    await button(page, 'Delete: Page 2').click();
    await site.download(button(page, 'Download PDF'));
    await expect(page.getByText('the form no longer does everything by itself')).toBeVisible();
    await site.expectToFit('what is said of a form that does not add up any more');
  },

  async 'pdf-redact'(page, site) {
    site.expectError(/Error: invalid/);
    site.expectError(/Error: password/);
    await site.open('/pdf-redact');
    await site.drop(unknown(`${LONG}.pdf`));
    await expect(said(page)).toContainText('This file cannot be opened as a PDF.');
    await site.expectToFit('a file that does not open');

    await site.drop(contract);
    await unlock(page);
    await site.clickAt(page.getByRole('region', { name: 'Page 1' }), [50, 75], 595);
    await expect(asked(page, 'Now click the opposite corner.')).toBeVisible();
    await site.expectToFit('what is to be done after the first corner of a box');
    await site.clickAt(page.getByRole('region', { name: 'Page 1' }), [220, 110], 595);
    await button(page, 'Download PDF').click();
    await expect(said(page)).toContainText('The same text is in other places too');
    await site.expectToFit('the warning that a text is in other places too');
    await button(page, 'Cover it there too').click();
    await expect(said(page)).toContainText('Boxes added: 1.');
    await site.download(button(page, 'Download PDF'));
    await expect(page.getByRole('heading', { name: 'Downloaded and checked' })).toBeVisible();
    await site.expectToFit('what was looked for in the new file');

    // Whoever draws a box while the file is made hears where they are what is said at the top.
    const letGo = await site.holdNextFile();
    await button(page, 'Download PDF').click();
    await site.drag(page.getByRole('region', { name: 'Page 2' }), [50, 200], [220, 235], 595);
    await site.download(letGo);
    await expect(page.locator('.notice-unseen')).toContainText('The file was made without your latest changes.');
    await site.expectToFit('a file without the latest changes');
    await expect(page.locator('.notice-unseen')).toBeVisible();

    await site.open('/pdf-redact');
    await site.drop(damaged);
    await site.drag(page.getByRole('region', { name: 'Page 1' }), [50, 88], [220, 98], 595);
    await button(page, 'Download PDF').click();
    await expect(said(page)).toContainText('Part of what you covered can still be seen');
    await site.expectToFit('the warning that a box covers a text only in part');
    await button(page, 'Cover all of it').click();
    await expect(said(page)).toContainText('Boxes added: 1.');
    await button(page, 'Download PDF').click();
    await expect(said(page)).toContainText('Not everything can be shown');
    await site.expectToFit('the question about a page that cannot be shown whole');

    await site.open('/pdf-redact');
    await site.drop(rawPdf('cv.pdf', {
      ...rawPages(['', '']), 3: '<< /Font << /F1 30 0 R >> >>', ...outsideFont(30, { widths: '/W [4162 [990]]' }), 5: stream('BT /F1 24 Tf 60 740 Td <4e00> Tj ET'), 7: stream('BT /F1 24 Tf 60 740 Td <4e00> Tj ET'),
    }));
    await site.drag(page.getByRole('region', { name: 'Page 1' }), [50, 75], [220, 110], 595);
    await site.download(button(page, 'Download PDF'));
    await expect(page.getByText('The new file still has a font that tells')).toBeVisible();
    await site.expectToFit('the pages with a font that still tells something');
  },

  async 'pdf-sign'(page, site) {
    site.expectError(/Error: invalid/);
    site.expectError(/Error: password/);
    const signature = `data:image/png;base64,${Buffer.from(png('signature.png', 300, 100, '#1c3296').bytes).toString('base64')}`;
    await site.open('/pdf-sign', { storage: { 'jackofsome:pdf-sign:signature': JSON.stringify({ src: signature }) } });
    await site.drop(unknown(`${LONG}.pdf`));
    await expect(said(page)).toContainText('This file cannot be opened as a PDF.');
    await site.expectToFit('a file that does not open');

    await site.drop(contract);
    await unlock(page);
    await expect(page.getByText('This form asks for a password.')).toBeVisible();
    await button(page, 'Text').click();
    await site.clickAt(page.getByRole('region', { name: 'Page 1', exact: true }), [100, 100], 595);
    await page.keyboard.insertText(`${LONG} `.repeat(400));
    await page.keyboard.press('Escape');
    await expect(said(page)).toContainText('The text on page 1 is too long to fit on it');
    await site.expectToFit('a text that is too long for its page');
    await button(page, 'Undo').click();
    await button(page, 'Check').click();
    await site.clickAt(page.getByRole('region', { name: 'Page 1', exact: true }), [570, 100], 595);
    await button(page, 'Move').click();
    await expect(asked(page, 'Now click where it should go.')).toBeVisible();
    await site.expectToFit('what is to be done after "Move"');
    await page.keyboard.press('Escape');
    await button(page, 'Undo').click();
    await button(page, 'Select').click();
    const total = page.getByRole('textbox', { name: 'total' });
    await total.fill('\u{1F44D}');
    await button(page, 'Download PDF').click();
    await expect(said(page)).toContainText('cannot be written to the PDF');
    await site.expectToFit('a form with a character that cannot be written');
    await total.fill(LONG.repeat(3));
    await button(page, 'Download PDF').click();
    await expect(button(page, 'Download anyway')).toBeVisible();
    await site.expectToFit('the question about a text that is too long for its field');

    await button(page, 'Change signature').click();
    const dialog = page.getByRole('dialog', { name: 'Your signature' });
    await site.clickAt(dialog.locator('canvas'), [40, 40]);
    await button(page, 'Place signature').click();
    await expect(dialog.getByRole('alert')).toContainText('A dot is too small for a signature.');
    await site.expectToFit('the dialog for a signature that is drawn');
    await dialog.getByRole('tab', { name: 'Type' }).click();
    await dialog.getByLabel('Name', { exact: true }).fill(LONG);
    await dialog.getByRole('checkbox', { name: 'Remember my signature' }).uncheck();
    await expect(dialog.getByRole('status')).toHaveText('The signature saved in this browser was deleted.');
    await site.expectToFit('the dialog for one that is typed, after another was forgotten');
    await dialog.getByRole('tab', { name: 'Photo' }).click();
    await site.give(drawing, dialog);
    await expect(dialog.getByRole('alert')).toContainText('No signature was found in the photo.');
    await expectNotes(dialog);
    await site.expectToFit('the dialog for one from a photo');

    await site.open('/pdf-sign');
    await site.drop(scriptedForm(`${LONG}.pdf`, {
      [`${LONG}1`]: { scripts: { V: 'event.value = "another";' } }, [`${LONG}2`]: { scripts: { V: 'event.rc = false;' } }, [`${LONG}3`]: { isLocked: true, scripts: { C: 'nothing();' } },
    }));
    for (const index of [0, 1]) await page.getByRole('textbox').nth(index).fill('one');
    await button(page, 'Select').click();
    await expect(page.getByText('The form does not accept what you entered')).toBeVisible();
    await expect(page.getByText('The form could not calculate these fields')).toBeVisible();
    await site.expectToFit('what is said of fields that a form changes, refuses and cannot calculate');
  },

  async resize(page, site) {
    site.expectError(/^console\.error: \w*Error: /);
    await withoutHeic(page);
    await page.clock.install();
    await site.open('/resize');
    await site.expectToFit('no image yet');
    await site.holdFile('late.png');
    await site.drop([
      unknown('late.png'), unknown(`${LONG}.jpg`), jpeg(`${LONG}.jpeg`, 800, 600, grain), photo, drawing,
      // Three that no picture can be made of: one with a letter that is none, one that is a part of itself, and one with nothing in it.
      { name: 'letter.svg', bytes: Buffer.from('<svg><title>\xff</title></svg>', 'latin1') },
      textFile('endless.svg', '<svg id="a"><use href="#a"/></svg>'), svg('empty', ''),
    ]);
    await expect(page.getByText('Working…')).toBeVisible();
    await page.clock.runFor(10_000);
    await expect(page.getByText(LATE)).toBeVisible();
    await expect(said(page)).toHaveCount(4);
    await expect(button(page, 'Download all')).toBeEnabled();
    await expectNotes(page);
    await site.expectToFit('images, and some that do not open or have not arrived');
    const limits = ['File up to', 'Longest side up to'].map((name) => page.getByRole('textbox', { name }));
    for (const limit of limits) await limit.fill('1 5');
    await expect(said(page).filter({ hasText: 'This size cannot be read.' })).toHaveCount(2);
    await site.expectToFit('two limits that cannot be read');
    for (const limit of limits) await limit.fill('');

    // What floats over the page, in the longer of its forms.
    site.expectError(/^Missing file: .*\/assets\//);
    await loseFiles(page, HEIC_DECODER, 'the home page');
    await site.drop(heic('photo.heic', 320, 240, '#ffffff'), page.locator('main'));
    await button(page, 'Try again').click();
    await expect(button(page, 'Reload the page')).toBeVisible();
    await site.expectToFit('an image that waits for a file of the site');
  },
};

test('every tool is looked at', () => {
  expect(Object.keys(WALKS)).toEqual(TOOLS);
});

for (const [tool, walk] of Object.entries(WALKS)) {
  test(`all of ${tool} fits on a narrow screen`, async ({ page, site }) => walk(page, site));
}

for (const isOld of [false, true]) {
  test(`what floats over the work stays in the window${isOld ? ' of an old browser' : ''}, however long a name in it is`, async ({ page, site }) => {
    // Safari 16.4 gave it the whole width of the window, and cut it off at one edge.
    if (isOld) await ageBrowser(page);
    // In this language Safari counts such a name as one word, though it parts it.
    await site.open('/pdf-pages', { lang: 'ar' });
    await site.drop(await pdf('plan.pdf', Array(8).fill('Page')));
    const lastPage = page.getByRole('listitem').last().getByRole('button').first();
    await expect(lastPage).toBeVisible();
    const letGo = await site.holdNextFile();
    await site.drop(svg('logo', words), page.locator('main'));
    // Whoever has gone on before the answer comes hears there what is said at the top.
    await lastPage.click();
    await letGo();
    const message = page.locator('.notice-unseen');
    await expect(message).toContainText('Vertrag_');
    const { x, width } = (await message.boundingBox())!;
    expect([x, width]).toEqual([16, 320 - 2 * 16]);
  });
}

test('all that the home page says, and what stands in place of a tool, fits on a narrow screen', async ({ page, site }) => {
  await page.clock.install();
  await site.open('/');
  await site.drop(await pdf(`${LONG}.pdf`, ['Contract']));
  await expect(said(page)).toContainText('What should we do with');
  await site.expectToFit('the question which tool to use');
  await site.drop([photo, textFile(`${LONG}.tiff`, 'x')]);
  await expect(said(page)).toContainText('There is no tool for this kind of image yet.');
  await site.expectToFit('a file that no tool opens');
  await site.holdFile('late.pdf');
  await site.drop(unknown('late.pdf'));
  await expect(page.locator('.dropzone')).toContainText('Loading…');
  await page.clock.runFor(10_000);
  await expect(said(page)).toContainText(LATE);
  await site.expectToFit('a file that has not arrived yet');
  await holdFiles(page, /\/assets\/JsonTool-/);
  await page.locator('a[href="/json"]').click();
  await expect(page.getByText('Loading…')).toBeVisible();
  await page.clock.runFor(10_000);
  await expect(said(page)).toContainText('The connection may be slow.');
  await site.expectToFit('a tool that is long in coming');

  site.expectError(/^Missing file: http:.*\/no-such-tool$/);
  await site.open('/no-such-tool');
  await site.expectToFit('an address that does not exist');
  for (const instead of ['no answer', 'a new version'] as const) {
    site.expectError(/did not arrive|Failed to load resource|Failed to fetch|NetworkError|Missing file/);
    await loseFiles(page, /\/assets\/ResizeTool-/, instead);
    await site.open('/resize');
    await site.expectToFit(`${instead} when a tool is asked for`);
  }
});

test('what is said to whoever has the page open inside another app fits on a narrow screen', async ({ page, site, browserName }) => {
  test.skip(browserName === 'firefox', 'No app shows a page with the engine of Firefox');
  const sheet = await beInsideAnApp(page);
  await site.open('/');
  await expect(page.getByText('This page is open inside another app')).toBeVisible();
  await site.expectToFit('the notice on the home page');

  await site.open('/pdf-pages');
  await site.drop(await pdf(`${LONG}.pdf`, ['Contract', 'Annex']));
  await sheet.next('too late');
  await button(page, 'Download PDF').click();
  await expect(said(page)).toContainText('is ready.');
  await site.expectToFit('a finished file that waits for another press');
  await button(page, 'Delete: Page 2').click();
  await expect(said(page)).toContainText('The file was made without your latest changes.');
  await site.expectToFit('a file that waits and does not have the latest changes');
});

for (const [tool, work] of Object.entries(AT_WORK)) {
  test(`${tool} fits on a small phone, where it has a button more, for sharing`, async ({ page, site }) => {
    await beOnAPhone(page, { isIphone: true });
    await site.open(`/${tool}`, { storage });
    await work(page, site);
    await expect(page.getByRole('button', { name: 'Share' }).first()).toBeVisible();
    await site.expectToFit('all of its buttons');
    if (!WITH_LESS[tool]) return;
    await WITH_LESS[tool](page);
    await site.expectToFit('its buttons for a single file, or with nothing selected');
  });
}

test('what is said to whoever shares a file fits on a small phone', async ({ page, site }) => {
  site.expectError(/Error: password/);
  const sheet = await beOnAPhone(page);
  await site.open('/pdf-redact');
  await site.drop(await pdf(`${LONG}.pdf`, ['Maria Petrova', 'Maria Petrova']));
  await site.drag(page.getByRole('region', { name: 'Page 1' }), [50, 60], [200, 90], 595);
  await button(page, 'Share').click();
  await expect(button(page, 'Share as it is')).toBeVisible();
  await site.expectToFit('the warning that a text is in other places too');
  await sheet.next('too late');
  await button(page, 'Share as it is').click();
  await expect(said(page).filter({ hasText: 'is ready.' })).toBeVisible();
  await site.expectToFit('a finished file that waits for another press');

  await site.open('/pdf-pages');
  await site.drop(spread);
  await button(page, 'Delete: Page 2').click();
  await button(page, 'Share').click();
  await expect(button(page, 'Share as it is')).toBeVisible();
  await site.expectToFit('the question about a page that still carries another one');

  await site.open('/pdf-sign');
  await site.drop(contract);
  await unlock(page);
  await page.getByRole('textbox', { name: 'total' }).fill(LONG.repeat(3));
  await button(page, 'Share').click();
  await expect(button(page, 'Share anyway')).toBeVisible();
  await site.expectToFit('the question about a text that is too long for its field');
});
