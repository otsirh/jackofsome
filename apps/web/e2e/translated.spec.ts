import {
  beInsideAnApp, beOnAPhone, expect, grain, holdFiles, jpeg, outsideFont, pdf, png, rawPages, rawPdf, scriptedForm, stream, sumForm, test, textFile, TOOLS,
  type Person, type ShareSheet, type Twins,
} from '@jackofsome/e2e';

// Many people let their browser translate every page that they open. What a tool says has to go on changing then, nothing
// may break, and what the person has typed or opened stays as it is. All that comes from the person begins with "zebra"
// here: by that `expectSame()` tells it from what the site says.

const button = ({ page, say }: Person, name: string) => page.getByRole('button', { name: say(name), exact: true });
const press = (twins: Twins, name: string) => twins.both((person) => button(person, name).click());
const textbox = ({ page, say }: Person, name: string) => page.getByRole('textbox', { name: say(name), exact: true });
const fill = (twins: Twins, name: string, text: string) => twins.both((person) => textbox(person, name).fill(text));
const sheet = ({ page, say }: Person, number: number) => page.getByRole('region', { name: say(`Page ${number}`), exact: true });
/** In a form that was opened. Its name is a name of the person, but Safari translates it all the same. */
const fillForm = (twins: Twins, index: number, text: string) => twins.both(({ page }) => page.locator('[data-field]').nth(index).fill(text));
const write = (twins: Twins, text: string) => twins.both(({ page }) => page.keyboard.insertText(text));
const escape = (twins: Twins) => twins.both(({ page }) => page.keyboard.press('Escape'));
/** In another language afterwards, and all that is there is said in that. */
async function speakGerman(twins: Twins, says: string): Promise<void> {
  await twins.both(({ site }) => site.chooseLanguage('de'));
  await twins.expectSame(says);
}
const WIDTH = 595;

const WALKS: Record<string, (twins: Twins) => Promise<void>> = {
  async annotate(twins) {
    await twins.open('/annotate');
    const drawing = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><text x="20" y="300" font-family="zebra">zebra<animate attributeName="x" to="40" dur="1s"/></text></svg>';
    await twins.both(({ site }) => site.drop(textFile('zebra.svg', drawing)));
    await twins.expectSame('This browser does not have the font zebra');
    await twins.expectSame('An animation becomes a still image.');
    await press(twins, 'Hide');
    await twins.expectSame('Drag over what must not be seen.');
    // Not as far as where the page would have to be scrolled: the buttons stay at its top, and would be over the beginning.
    await twins.both(({ page, site }) => site.drag(page.locator('canvas'), [50, 50], [300, 120], 600));
    await press(twins, 'Text');
    await twins.both(({ page, site }) => site.clickAt(page.locator('canvas'), [400, 100], 600));
    await write(twins, 'zebra');
    await escape(twins);
    await twins.expectSame('Click where you want to write.');
    // As for whoever has only a finger.
    for (const type of ['pointerdown', 'pointerup']) {
      await twins.both(({ page }) => page.locator('.hint').dispatchEvent(type, { pointerType: 'touch', pointerId: 9, isPrimary: true, bubbles: true }));
    }
    await press(twins, 'Box');
    await twins.expectSame('Drag around a part of the image.');
    await twins.both(({ page, site }) => site.clickAt(page.locator('canvas'), [400, 200], 600));
    await twins.expectSame('Now click the opposite corner.');
    await press(twins, 'Arrow');
    await twins.both(({ page, site }) => site.clickAt(page.locator('canvas'), [400, 200], 600));
    await twins.expectSame('Now click what the arrow should point at.');
    await escape(twins);
    await speakGerman(twins, 'Ziehe');
  },

  async diff(twins) {
    await twins.open('/diff');
    await twins.expectSame('Put text on both sides to see the differences.');
    await twins.both(async (person) => {
      await person.site.drop(textFile('zebra1.txt', 'zebra 1\nzebra 2\nzebra 3'), textbox(person, 'Old version'));
      await person.site.drop(textFile('zebra2.txt', 'zebra 1\nzebra 4 zebra\nzebra 3'), textbox(person, 'New version'));
    });
    await twins.expectSame('1 line changed');
    await press(twins, 'Swap');
    await fill(twins, 'Old version', 'zebra 1\nzebra 2\nzebra 3');
    await fill(twins, 'New version', 'zebra 1\nzebra 2\nzebra 3\nzebra 4');
    await twins.expectSame('1 added');
    await press(twins, 'Side by side');
    await fill(twins, 'New version', 'zebra 1\nzebra\u00a0\u200b2\nzebra\u00a03');
    await twins.expectSame('no-break space');
    await fill(twins, 'New version', 'zebra 1\nzebra\u200b2\nzebra 3');
    await twins.expectSame('invisible character');
    const marked = textFile('zebra1.txt', '\ufeffzebra 1\r\nzebra 2\r\n');
    const inUtf16 = { name: 'zebra1.txt', bytes: Buffer.from('\ufeffzebra 1\r\nzebra 2\r\n', 'utf16le') };
    await twins.both(async (person) => {
      await person.site.drop(textFile('zebra2.txt', 'zebra 1\nzebra 3\n'), textbox(person, 'New version'));
      await person.site.drop(marked, textbox(person, 'Old version'));
    });
    await twins.expectSame('starts with a byte order mark');
    await twins.expectSame('The line endings differ too');
    await twins.both((person) => person.site.drop(inUtf16, textbox(person, 'Old version')));
    await twins.expectSame('The files are in different encodings');
    await fill(twins, 'Old version', 'zebra\u00e9 1');
    await fill(twins, 'New version', 'zebrae\u0301 1');
    await twins.expectSame('are stored differently in the two versions');
    await speakGerman(twins, 'Keine Unterschiede');
  },

  async json(twins) {
    await twins.open('/json');
    await twins.expectSame('The formatted JSON will appear here.');
    await fill(twins, 'JSON', '{"zebra1": [1, 2], "zebra2": 3, "zebra2": "zebra3"}');
    await twins.expectSame('2 items');
    for (const [row, says] of [['zebra2: 3', 'This row has no path'], ['zebra2: "zebra3"', 'Copy path']] as const) {
      await twins.both(({ page }) => page.getByRole('button', { name: row, exact: true }).click());
      await twins.expectSame(says);
    }
    for (const [text, says] of [
      ['{"zebra1": [1], "zebra2": "zebra4"}', '1 item'],
      ['{"zebra1": [], "zebra2": "zebra4"}', 'Valid JSON'],
      ['{"zebra1": [], "zebra1": "zebra4"}', 'Keys repeated within one object'],
      ['{"zebra1": 1,}', 'There is an extra comma after the last item.'],
      ['{"zebra1": 1', 'The text ends before the JSON does.'],
      [`{"zebra1": "${'zebra'.repeat(50)}" "zebra"}`, 'Line 1, column 265'],
      ['{"zebra1":\u00a01}', 'no-break space'],
      ['\ufeff{"zebra1": 1}', 'At the start there is a byte order mark'],
      ['{"zebra1": "zebra\u200bzebra"}', 'Valid JSON'],
    ] as const) {
      await fill(twins, 'JSON', text);
      await twins.expectSame(says);
    }
    await twins.both((person) => person.site.drop({ name: 'zebra.json', bytes: Buffer.from('\ufeff{"zebra1": 1}', 'utf16le') }, textbox(person, 'JSON')));
    await twins.expectSame('This file was read as');
    await twins.both((person) => person.site.drop(textFile('zebra.json', `[${'"zebra1", '.repeat(150_000)}1]`), textbox(person, 'JSON')));
    await twins.expectSame('This text is too large to edit here');
    await press(twins, 'Clear');
    await fill(twins, 'JSON', '{"zebra1": [1]}');
    await press(twins, 'Formatted');
    await fill(twins, 'JSON', '{"zebra1": [2, 3]}');
    await twins.expectSame('Valid JSON');
    await press(twins, 'Tree');
    await speakGerman(twins, '2 Elemente');
  },

  async 'pdf-compress'(twins) {
    const scan = (name: string) => pdf(name, [{
      draw: async (page, { doc }) => page.drawImage(await doc.embedJpg(jpeg('scan.jpg', 400, 300, grain).bytes), { x: 50, y: 100, width: 400, height: 300 }),
    }]);
    const files = [await scan('zebra1.pdf'), await scan('zebra2.pdf'), rawPdf('zebra3.pdf', rawPages(['zebra']), { lock: { revision: 4, user: 'zebra' } })];
    await twins.open('/pdf-compress');
    await twins.expectSame('Drop PDFs here');
    await twins.both(({ site }) => site.drop(files[0]!));
    await twins.expectSame('Type the largest size the file may have.');
    await fill(twins, 'File up to', '1 kB');
    await twins.expectSame('It cannot get down to 1 kB.');
    await fill(twins, 'File up to', '2 kB');
    await twins.expectSame('It cannot get down to 2 kB.');
    await twins.both(({ page, site }) => site.drop(files.slice(1), page.locator('main')));
    // The files are worked on one after the other. What the second one says moves the third one down, and a press would miss.
    await twins.both(({ page, say }) => expect(page.getByText(say('It cannot get down to 2 kB.'))).toHaveCount(2));
    await twins.expectSame('This file is password protected');
    await press(twins, 'Enter password: zebra3.pdf');
    await twins.expectSame('Show password');
    await press(twins, 'Cancel');
    await fill(twins, 'File up to', '100 kB');
    await twins.expectSame('Download all');
    await fill(twins, 'File up to', '1 5');
    await twins.expectSame('This size cannot be read.');
    await speakGerman(twins, 'Diese Größe');
  },

  async 'pdf-pages'(twins) {
    const withFile = (name: string, file: string) => pdf(name, [{ text: 'zebra', draw: async (_, { doc }) => void (await doc.attach(Buffer.from('zebra'), file)) }]);
    await twins.both(({ page }) => page.clock.install());
    await twins.open('/pdf-pages');
    await twins.expectSame('Drop PDF files and photos here');
    const files = [await pdf('zebra1.pdf', ['zebra', 'zebra', 'zebra']), await withFile('zebra2.pdf', 'zebra2.xml')];
    await twins.both(({ site }) => site.drop(files));
    await twins.expectSame('There is an attached file that no page shows');
    const more = await withFile('zebra3.pdf', 'zebra3.xml');
    await twins.both(({ page, site }) => site.drop(more, page.locator('main')));
    await twins.expectSame('There are attached files that no page shows');
    await twins.both(({ page, say }) => page.getByRole('button', { name: say('Page 2. ') }).click());
    await twins.expectSame('Selected: 1');
    await press(twins, 'Delete');
    await twins.expectSame('zebra1.pdf, p. 3');
    await twins.both(({ page, site }) => site.drop(sumForm('zebra6.pdf', 'zebra'), page.locator('main')));
    await twins.both(({ page, say }) => page.getByRole('button', { name: say('Page 6. ') }).click());
    await press(twins, 'Delete');
    await twins.both((person) => person.site.download(button(person, 'Download PDF')));
    await twins.expectSame('On page 5 the form no longer does everything by itself');
    await twins.both(({ site }) => site.holdFile('zebra4.pdf'));
    await twins.both(({ page, site }) => site.drop([textFile('zebra5.docx', 'zebra'), textFile('zebra4.pdf', 'zebra')], page.locator('main')));
    await twins.expectSame('This is a Word file.');
    await twins.both(({ page }) => page.clock.runFor(10_000));
    await twins.expectSame('The file has not arrived yet.');
    await speakGerman(twins, 'Ausgewählt');
  },

  async 'pdf-redact'(twins) {
    await twins.open('/pdf-redact');
    await twins.expectSame('Drop a PDF here');
    // The last page shares a font with the first one that stays as it is.
    const letter = stream('BT /F2 24 Tf 60 600 Td <4e00> Tj ET');
    const shared = { 3: '<< /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> /F2 30 0 R >> >>', ...outsideFont(30, { widths: '/W [4162 [990]]' }) };
    const file = rawPdf('zebra1.pdf', { ...rawPages(['zebra1', 'zebra1 zebra2', '']), ...shared, 4: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents [5 0 R 9 0 R] >>', 9: letter });
    await twins.both(({ site }) => site.drop([file, textFile('zebra2.pdf', 'zebra')]));
    await twins.expectSame('Only one file at a time can be opened here.');
    await twins.expectSame('Drag over what has to disappear.');
    await press(twins, 'Zoom in');
    await twins.expectSame('%');
    await twins.both((person) => person.site.clickAt(sheet(person, 1), [50, 75], WIDTH));
    await twins.expectSame('Now click the opposite corner.');
    await twins.both((person) => person.site.clickAt(sheet(person, 1), [400, 110], WIDTH));
    await twins.expectSame('Becomes a picture');
    await press(twins, 'Download PDF');
    await twins.expectSame('The same text is in other places too');
    await press(twins, 'Cover it there too');
    await twins.expectSame('Boxes added: 1.');
    // What is said at the top of the page is said at the bottom of the window too, where somebody has gone on drawing.
    await twins.both(async (person) => {
      const letGo = await person.site.holdNextFile();
      await button(person, 'Download PDF').click();
      await person.site.drag(sheet(person, 2), [50, 200], [220, 235], WIDTH);
      await person.site.download(letGo);
      await expect(person.page.locator('.notice-unseen')).toBeVisible();
    });
    await twins.expectSame('The file was made without your latest changes.');
    await twins.both((person) => person.site.download(button(person, 'Download PDF')));
    await twins.expectSame('2 pages are now pictures');
    await twins.expectSame('The new file still has a font that tells');
    await speakGerman(twins, 'Heruntergeladen');
  },

  async 'pdf-sign'(twins) {
    const form = rawPdf('zebra.pdf', {
      ...rawPages(['zebra']),
      1: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R 21 0 R 22 0 R 23 0 R] /DR 3 0 R /DA (/F1 12 Tf 0 g) >> >>',
      4: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources 3 0 R /Contents 5 0 R /Annots [20 0 R 21 0 R 22 0 R 23 0 R] >>',
      20: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T (zebra1) /V (zebra) /Rect [60 600 300 620] >>',
      21: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Tx /T (zebra2) /Rect [60 560 90 580] >>',
      22: `<< /Type /Annot /Subtype /Widget /F 4 /FT /Ch /Ff ${1 << 17} /T (zebra3) /Opt [(zebra4) (zebra5)] /V (zebra4) /Rect [60 520 300 540] >>`,
      23: '<< /Type /Annot /Subtype /Widget /F 4 /FT /Sig /T (zebra6) /Rect [60 100 260 150] >>',
    });
    await twins.open('/pdf-sign');
    await twins.expectSame('Drop a PDF here');
    await twins.both(({ site }) => site.drop(form));
    await twins.expectSame('Fill in the form fields.');
    await press(twins, 'Zoom in');
    await twins.expectSame('%');
    await press(twins, 'Text');
    await twins.expectSame('Click where you want to write.');
    await twins.both((person) => person.site.clickAt(sheet(person, 1), [100, 200], WIDTH));
    await write(twins, 'zebra7\n'.repeat(200));
    await escape(twins);
    await twins.expectSame('The text on page 1 is too long to fit on it');
    await press(twins, 'Check');
    await twins.both((person) => person.site.clickAt(sheet(person, 1), [450, 200], WIDTH));
    await press(twins, 'Move');
    await twins.expectSame('Now click where it should go.');
    await escape(twins);
    await press(twins, 'Select');
    await fillForm(twins, 0, 'zebra8 '.repeat(40));
    await fillForm(twins, 1, 'zebra9 '.repeat(40));
    await twins.expectSame('This text is too long for the field');
    await press(twins, 'Download PDF');
    await twins.expectSame('zebra1 (Page 1), zebra2 (Page 1)');
    await fillForm(twins, 0, 'zebra\u{f0c4}');
    await twins.expectSame('Download anyway');
    await press(twins, 'Download anyway');
    await twins.expectSame('cannot be written to the PDF');
    await press(twins, 'Signature');
    await twins.expectSame('Your signature');
    await twins.both(({ page, say }) => page.getByRole('tab', { name: say('Type') }).click());
    await fill(twins, 'Name', 'zebra');
    await twins.both(({ page, say }) => page.getByRole('checkbox', { name: say('Remember my signature in this browser') }).check());
    await twins.expectSame('Place signature');
    await press(twins, 'Place signature');
    await press(twins, 'Change signature');
    // Both have one storage, and what one of them has forgotten is forgotten for the other one too.
    const { page, say } = twins.translated;
    await page.getByRole('checkbox', { name: say('Remember my signature in this browser') }).uncheck();
    await twins.expectSame('The signature saved in this browser was deleted.');
    await twins.both(({ page, say }) => page.getByRole('tab', { name: say('Photo') }).click());
    await twins.expectSame('Sign on white paper');
    await escape(twins);
    await twins.open('/pdf-sign');
    await twins.both(({ site }) => site.drop(scriptedForm('zebra10.pdf', {
      zebra11: { scripts: { V: 'event.value = "zebra12";' } }, zebra13: { scripts: { V: 'event.rc = false;' } }, zebra14: { isLocked: true, scripts: { C: 'zebra();' } },
    })));
    await fillForm(twins, 0, 'zebra15');
    await fillForm(twins, 1, 'zebra16');
    await press(twins, 'Select');
    await twins.expectSame('The form has changed what you entered in these fields: zebra11 (Page 1).');
    await twins.expectSame('The form does not accept what you entered in these fields: zebra13 (Page 1).');
    await twins.expectSame('The form could not calculate these fields: zebra14 (Page 1).');
    await speakGerman(twins, 'PDF herunterladen');
  },

  async resize(twins) {
    await twins.open('/resize');
    await twins.expectSame('Drop images here');
    await twins.both(({ site }) => site.drop([png('zebra1.png', 600, 400, '#ffffff'), png('zebra2.png', 300, 400, '#ffffff'), textFile('zebra3.png', 'zebra')]));
    await twins.expectSame('This browser cannot open this image.');
    await twins.expectSame('600 × 400');
    await fill(twins, 'Longest side up to', '200');
    await twins.expectSame('200 × 133');
    await fill(twins, 'Longest side up to', '1 5');
    await twins.expectSame('This size cannot be read.');
    await press(twins, 'PNG');
    await fill(twins, 'Longest side up to', '100');
    await twins.expectSame('100 × 67');
    await press(twins, 'Remove: zebra2.png');
    await speakGerman(twins, 'Die neuen Dateien');
  },
};

test('every tool is walked through', () => {
  expect(Object.keys(WALKS)).toEqual(TOOLS);
});

for (const [tool, walk] of Object.entries(WALKS)) {
  test(`${tool} goes on working on a page that the browser translates, and says what it says otherwise`, async ({ twins, site }) => {
    if (['pdf-pages', 'resize'].includes(tool)) site.expectError(/^console\.error: \w*Error: /);
    await walk(twins);
  });
}

test('the home page goes on working when the browser translates it', async ({ twins }) => {
  const image = png('zebra.png', 60, 40);
  await twins.both(({ page }) => page.clock.install());
  await twins.open('/');
  await twins.expectSame('Drop files here');
  for (const [files, says] of [
    [[textFile('zebra.pdf', 'zebra')], 'What should we do with zebra.pdf?'],
    [[textFile('zebra1.pdf', 'zebra'), textFile('zebra2.pdf', 'zebra')], 'What should we do with these 2 files?'],
    [[image, textFile('zebra.tiff', 'zebra')], 'There is no tool for this kind of image yet.'],
    [[{ name: 'zebra', bytes: Uint8Array.of(0, 1, 2) }], 'There is no tool for this kind of file yet.'],
    [[image, textFile('zebra.docx', 'zebra')], 'A Word file cannot be opened here yet.'],
  ] as const) {
    await twins.both(({ site }) => site.drop([...files]));
    await twins.expectSame(says);
  }
  await speakGerman(twins, 'zebra.docx');
});

test('what is long in coming is told of on a translated page too', async ({ twins }) => {
  const letGo = new Map<Person, () => void>();
  const hold = (files: RegExp) => twins.both(async (person) => letGo.set(person, (await holdFiles(person.page, files)).letGo));
  const arrive = () => twins.both(async (person) => letGo.get(person)!());
  const wait = () => twins.both(({ page }) => page.clock.runFor(10_000));
  await twins.both(({ page }) => page.clock.install());
  await twins.open('/');
  await hold(/\/assets\/JsonTool-/);
  await twins.both(({ page }) => page.locator('a[href="/json"]').click());
  await twins.expectSame('Loading…');
  await wait();
  await twins.expectSame('The connection may be slow.');
  await arrive();
  await twins.expectSame('The formatted JSON will appear here.');
  await hold(/\/assets\/de-/);
  await twins.both(({ site }) => site.languageMenu.selectOption('de'));
  await wait();
  await twins.expectSame('The language has not changed yet.');
  await arrive();
  await twins.expectSame('Hier erscheint das formatierte JSON.');
});

test('whoever has it open inside another app is told so on a translated page too', async ({ twins, browserName }) => {
  test.skip(browserName === 'firefox', 'No app shows a page with the engine of Firefox');
  const sheets = new Map<Person, Awaited<ReturnType<typeof beInsideAnApp>>>();
  await twins.both(async (person) => sheets.set(person, await beInsideAnApp(person.page)));
  await twins.open('/');
  await twins.expectSame('This page is open inside another app');
  await twins.both(({ site, say }) => site.follow(say('Format and check JSON')));
  await twins.expectSame('/json');
  await twins.both((person) => person.site.drop(textFile('zebra.json', '{"zebra": 1}'), textbox(person, 'JSON')));
  await twins.both((person) => sheets.get(person)!.next('too late'));
  await press(twins, 'Download');
  await twins.expectSame('zebra.json is ready.');
  await fill(twins, 'JSON', '{"zebra": 2}');
  await twins.expectSame('The file was made without your latest changes.');
  await speakGerman(twins, '/json');
});

test('whoever shares a file from a phone is asked and told the same on a translated page', async ({ twins }) => {
  const sheets = new Map<Person, ShareSheet>();
  await twins.both(async (person) => sheets.set(person, await beOnAPhone(person.page)));
  await twins.open('/pdf-redact');
  await twins.both(({ site }) => site.drop(rawPdf('zebra.pdf', rawPages(['zebra1', 'zebra1 zebra2']))));
  await twins.both((person) => person.site.drag(sheet(person, 1), [50, 75], [400, 110], WIDTH));
  // The question is about what was asked for last, so the words of its button change.
  for (const [name, answer] of [['Share', 'Share as it is'], ['Download PDF', 'Download as it is'], ['Share', 'Share as it is']] as const) {
    await press(twins, name);
    await twins.expectSame(answer);
  }
  await twins.both((person) => sheets.get(person)!.next('too late'));
  await press(twins, 'Share as it is');
  await twins.expectSame('zebra-redacted.pdf is ready.');
  await speakGerman(twins, 'zebra-redacted.pdf');
});
