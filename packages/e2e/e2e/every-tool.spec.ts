import sharp from 'sharp';
import { expect, heic, jpeg, grain, pdf, png, quarters, readPdf, readZip, textFile, textOf, type Locator, type Page, type Site, type TestFile } from '../src/index.ts';
import { Host } from '../src/host.ts';
import { Look } from '../src/looks.ts';
import { findOverrated, OLDEST } from '../src/oldBrowser.ts';
import { OLD_ENGINE, testInOldest as test } from '../src/oldest.ts';

/**
 * Every tool once, from a file to what is saved. These are for the real Firefox 115 and Safari 16.4, which only the Playwright of their
 * time can drive ("Which browsers" in README). In today's browsers the tools have tests of their own. There these only show that they
 * are right themselves, so that whoever changes a tool sees it without an old browser.
 */
const SIZES = {
  'on a wide screen': { viewport: { width: 1280, height: 800 } },
  'on a phone': { viewport: { width: 390, height: 760 }, hasTouch: true, deviceScaleFactor: 2 },
};
const sizes = Object.entries(SIZES).slice(0, OLD_ENGINE ? undefined : 1);

const COLORS = quarters('#c03030', '#30a050', '#3050c0', '#e0c040');
const RED = '#e0261b';
const INK = '#1c3296';
const PAPER = 595;

/** With words set apart by a style, Safari 16.4 has the gap behind a number in Arabic in front of it. There is room for it. */
const OWN_GAP = OLD_ENGINE === 'safari' ? /^ar: with the text spread out, "[\d.]+" sticks out of .* by [23]$/ : undefined;

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const firstPage = (page: Page) => page.getByRole('region', { name: 'Page 1', exact: true });

/** Read by something that is no browser: an old one would be asked about itself. */
async function read({ bytes }: Pick<TestFile, 'bytes'>, width?: number): Promise<Look> {
  const { data, info } = await sharp(bytes).resize({ width }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return new Look(info.width, info.height, data);
}

/** A page of a saved PDF as somebody sees it who opens the file again, a pixel for each point. It is there once it has this colour. */
async function reopen(page: Page, { name, bytes }: TestFile, color: string, number = 1): Promise<Look> {
  const other = await page.context().newPage();
  await other.goto('/pdf-redact');
  await other.locator('main input[type=file]').first().setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
  const sheet = other.getByRole('region', { name: `Page ${number}`, exact: true });
  // It is drawn only when it comes into sight.
  await sheet.scrollIntoViewIfNeeded();
  const canvas = sheet.locator('canvas').first();
  let look: Look | undefined;
  await expect.poll(async () => {
    const address = await canvas.evaluate((drawn: HTMLCanvasElement) => drawn.toDataURL());
    look = await read({ bytes: Buffer.from(address.slice(address.indexOf(',') + 1), 'base64') }, PAPER);
    return look.find(color, 40) !== null;
  }, `${color} on page ${number} of ${name}`).toBe(true);
  await other.close();
  return look!;
}

/** What somebody does there. Returns what of it goes on paper, for those that can be printed. */
const ROUNDS: Record<string, (page: Page, site: Site) => Promise<Locator | void>> = {
  async annotate(page, site) {
    // From a phone held upright, which stores the picture on its side.
    await site.give(jpeg('photo.jpg', 600, 900, (_x, y) => (y < 450 ? '#e8e8e8' : '#a0c0e0'), { orientation: 6 }));
    const image = page.getByRole('img', { name: 'Image with annotations' });
    await image.waitFor();
    await button(page, 'Box').click();
    await site.drag(image, [60, 90], [240, 300], 600);
    await button(page, 'Text').click();
    await site.clickAt(image, [150, 650], 600);
    await page.getByRole('textbox', { name: 'Text' }).fill('Тук');
    await page.keyboard.press('Escape');

    const saved = await read(await site.download(button(page, 'Download')));
    expect([saved.width, saved.height]).toEqual([600, 900]);
    expect(saved.at(500, 100)).toBeColor('#e8e8e8');
    expect(saved.at(500, 800)).toBeColor('#a0c0e0');
    expect(saved.part({ x: 0, y: 0, width: 600, height: 400 }).find(RED, 60)).toBeNear({ x: 60, y: 90, width: 180, height: 210 }, 10);
    expect(saved.part({ x: 0, y: 500, width: 600, height: 400 }).find(RED, 60)).toBeNear({ x: 150 }, 15);
    return image;
  },

  async diff(page) {
    await page.getByRole('textbox', { name: 'Old version' }).fill('Наем: 500 лв.\nСрок: една година\n');
    await page.getByRole('textbox', { name: 'New version' }).fill('Наем: 550 лв.\nСрок: една година\nБез домашни любимци\n');
    await expect.poll(() => page.getByRole('status').first().textContent()).toBe('1 line changed, 1 added');
    expect(await page.locator('del').allTextContents()).toEqual(['500']);
    expect((await page.locator('ins').allTextContents())[0]).toBe('550');
    return page.getByRole('table');
  },

  async json(page, site) {
    await page.getByRole('textbox', { name: 'JSON' }).fill('{"име":"Иван","id":12345678901234567890,"price":1.50,"tags":["a",null]}');
    await button(page, 'Formatted').click();
    const saved = textOf(await site.download(button(page, 'Download')));
    expect(saved.trim()).toBe('{\n  "име": "Иван",\n  "id": 12345678901234567890,\n  "price": 1.50,\n  "tags": [\n    "a",\n    null\n  ]\n}');
    return page.getByText('12345678901234567890').last();
  },

  async 'pdf-compress'(page, site) {
    const scan = jpeg('scan.jpg', 800, 960, (x, y) => (x < 400 ? grain(x, y) : '#c03030'), { quality: 0.95 });
    await site.give(await pdf('Скан.pdf', [{
      text: 'Акт за раждане',
      draw: async (sheet, { doc }) => sheet.drawImage(await doc.embedJpg(scan.bytes), { x: 50, y: 100, width: 500, height: 600 }),
    }]));
    await page.getByRole('combobox', { name: 'File up to' }).selectOption('kb');
    await page.getByRole('textbox', { name: 'File up to' }).fill('100');
    await page.getByText('1 picture was saved again, smaller.').waitFor();
    const saved = await site.download(button(page, 'Download'));
    expect(saved.bytes.length).toBeLessThanOrEqual(100_000);
    expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['Акт за раждане']);
    expect((await reopen(page, saved, '#c03030')).at(425, 440)).toBeColor('#c03030', 16);
  },

  async 'pdf-pages'(page, site) {
    await site.give([await pdf('contract.pdf', ['First', 'Second'], { password: 'secret' }), png('shot.png', 400, 300, COLORS), heic('phone.heic', 320, 240, COLORS)]);
    await page.getByRole('textbox', { name: 'Password' }).fill('secret');
    await button(page, 'Open').click();
    await expect.poll(() => page.getByRole('listitem').count(), { timeout: 30_000 }).toBe(4);
    await button(page, 'Rotate: Page 2').click();
    // Without `exact`: the Playwright of Safari 16.4 counts in what the button keeps room for.
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    expect((await readPdf(saved)).pages.map(({ text, rotate }) => [text, rotate])).toEqual([['First', 0], ['Second', 90], ['', 0], ['', 0]]);
    for (const number of [3, 4]) {
      const look = await reopen(page, saved, '#c03030', number);
      const [red, yellow] = [look.find('#c03030', 40)!, look.find('#e0c040', 40)!];
      expect([red.x < yellow.x, red.y < yellow.y], `The picture on page ${number}`).toEqual([true, true]);
    }
  },

  async 'pdf-redact'(page, site) {
    await site.give(await pdf('contract.pdf', [{ text: [{ text: 'Maria Petrova', x: 160, y: 100, size: 20 }, { text: 'Rent', x: 60, y: 300 }] }, 'Rent: 500']));
    await firstPage(page).waitFor();
    await site.drag(firstPage(page), [150, 78], [310, 108], PAPER);
    const saved = await site.download(button(page, 'Download PDF'));
    await expect.poll(() => page.getByRole('status').allTextContents()).toContainEqual(expect.stringContaining('Downloaded and checked'));
    expect(saved).not.toHold('Petrova');
    // The page with the box is a picture now. In it the name is covered, and the rest is still to be read.
    expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', 'Rent: 500']);
    const look = await reopen(page, saved, '#000000');
    expect(look.part({ x: 152, y: 80, width: 156, height: 26 })).toLookLike('#000000');
    expect(look.part({ x: 55, y: 285, width: 40, height: 20 }).find('#000000', 120)).toBeNear({ x: 5, y: 6 }, 3);
  },

  async 'pdf-sign'(page, site) {
    await site.give(await pdf('Заявление.pdf', [{
      text: 'Заявление',
      draw: (sheet, { doc, font }) => {
        doc.getForm().createTextField('име').addToPage(sheet, { x: 100, y: 682, width: 300, height: 20, font });
        doc.getForm().createCheckBox('съгласен').addToPage(sheet, { x: 100, y: 642, width: 14, height: 14 });
      },
    }, 'Втора страница']));
    await page.getByRole('textbox', { name: 'име' }).fill('Мария Петрова');
    await page.getByRole('checkbox', { name: 'съгласен' }).check();
    await button(page, 'Text').click();
    await site.clickAt(firstPage(page).locator('[data-tool]'), [120, 300], PAPER);
    await page.keyboard.type('Дата: 2.1.2027');
    await page.keyboard.press('Escape');
    await button(page, 'Signature').click();
    const dialog = page.getByRole('dialog', { name: 'Your signature' });
    await dialog.getByRole('tab', { name: 'Type' }).click();
    await dialog.getByRole('textbox', { name: 'Name' }).fill('М. Петрова');
    await dialog.getByRole('button', { name: 'Place signature' }).click();
    await dialog.waitFor({ state: 'hidden' });

    const saved = await site.download(button(page, 'Download PDF'));
    const { pages: [first, second] } = await readPdf(saved);
    expect(first!.annotations.map(({ field, value }) => [field, value])).toEqual([['име', 'Мария Петрова'], ['съгласен', expect.not.stringMatching(/^(Off)?$/)]]);
    expect(first!.items.map(({ text }) => text)).toContain('Дата: 2.1.2027');
    expect(second!.text).toBe('Втора страница');
    expect((await reopen(page, saved, INK)).find(INK, 40)!.width).toBeGreaterThan(50);
  },

  async resize(page, site) {
    await site.give([jpeg('photo.jpg', 600, 900, COLORS, { orientation: 6 }), png('shot.png', 600, 400, COLORS), heic('phone.heic', 640, 480, COLORS)]);
    await page.getByLabel('Longest side up to').fill('300');
    const files = readZip(await site.download(button(page, 'Download all')));
    const looks = await Promise.all(files.map((file) => read(file)));
    expect(files.map(({ name }, index) => [name, looks[index]!.width, looks[index]!.height])).toEqual([['photo.jpg', 200, 300], ['shot.jpg', 300, 200], ['phone.jpg', 300, 225]]);
    for (const look of looks) expect(look.at(20, 20)).toBeColor('#c03030', 12);
  },
};

test.skip(({ browserName }) => !OLD_ENGINE && browserName === 'webkit', 'Macs are few, and there the tools have tests of their own');

for (const [size, use] of sizes) {
  test.describe(size, () => {
    test.use(use);

    for (const [tool, round] of Object.entries(ROUNDS)) {
      test(`a round through ${tool}`, async ({ page, site }) => {
        await page.goto(`/${tool}`);
        await page.locator('main').waitFor();
        const printed = await round(page, site);
        if (printed) await site.onPaper('A4', async () => expect(await printed.isVisible()).toBe(true));
        if (!OLD_ENGINE) return;
        // As it is now, with a file and what was done to it, also from the right to the left. In today's browsers others look after that.
        await site.expectToFit(tool, { except: OWN_GAP });
        // In light and in dark. Without a pointer, which an old browser has none of here, the corners of a box are small on a phone.
        if (size !== 'on a phone') await site.expectAccessible({ undecided: /./ });
      });
    }

    test('a PDF given on the home page opens in the tool that is chosen for it', async ({ page, site }) => {
      await page.goto('/');
      await page.locator('main').waitFor();
      await site.give(await pdf('contract.pdf', ['First']));
      await button(page, 'Fill and sign PDF').click();
      await firstPage(page).waitFor();
      expect(new URL(page.url()).pathname).toBe('/pdf-sign');
    });
  });
}

/** What broke in one of these browsers once, beside the rounds. */
test.describe('once broken', () => {
  test('a letter of two units stays whole in a text, and one that no font has is named', async ({ page, site }) => {
    await page.goto('/pdf-sign');
    await site.give(await pdf('contract.pdf', ['First']));
    await firstPage(page).waitFor();
    for (const [index, text] of ['Иван 👍', '𠮷野家'].entries()) {
      await button(page, 'Text').click();
      await site.clickAt(firstPage(page).locator('[data-tool]'), [120, 200 + index * 100], PAPER);
      const box = page.getByRole('textbox', { name: 'Text', exact: true });
      await box.waitFor();
      await page.keyboard.insertText(text);
      expect(await box.inputValue()).toBe(text);
      await page.keyboard.press('Escape');
    }
    await button(page, 'Download PDF').click();
    await expect.poll(() => page.getByRole('alert').allTextContents()).toContainEqual(expect.stringContaining('👍'));
  });

  test('small drawings are seen, every one of them', async ({ page, site }) => {
    const halves = '<rect width="20" height="20" fill="#c03030"/><rect x="20" width="20" height="20" fill="#3050c0"/>';
    const photo = `<image width="40" height="20" href="data:image/png;base64,${Buffer.from(png('', 400, 200, (x) => (x < 200 ? '#c03030' : '#3050c0')).bytes).toString('base64')}"/>`;
    const drawings = Array.from({ length: 10 }, (_, index) =>
      textFile(`${index}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><title>${index}</title>${index === 5 ? photo : halves}</svg>`));
    await page.goto('/resize');
    await site.give(drawings);
    await page.getByLabel('Longest side up to').fill('400');
    const files = readZip(await site.download(button(page, 'Download all')));
    expect(files.map(({ name }) => name)).toEqual(drawings.map(({ name }) => name.replace('svg', 'jpg')));
    for (const file of files) {
      const look = await read(file);
      expect([look.width, look.height]).toEqual([400, 200]);
      expect(look.at(100, 100), file.name).toBeColor('#c03030', 12);
      expect(look.at(300, 100), file.name).toBeColor('#3050c0', 12);
    }
  });
});

const testAway = test.extend<{ host: Host }>({
  host: async ({}, use) => {
    const host = await Host.start(process.env.E2E_ORIGIN!);
    await use(host);
    await host.stop();
  },
  baseURL: async ({ host }, use) => use(host.url),
  serviceWorkers: 'allow',
});

testAway('after the first visit it opens without a connection', async ({ page, host }) => {
  await page.goto('/');
  await host.isKept(page);
  host.disconnect();
  await page.goto('/json');
  await page.getByRole('textbox', { name: 'JSON' }).fill('[1]');
  await expect.poll(() => button(page, 'Download').isEnabled()).toBe(true);
});

test('the browser is as old as it says, and the list does not say too much of it', async ({ page, context }, { project }) => {
  const browser = OLD_ENGINE ?? (project.name === 'chrome109' ? 'chrome' : undefined);
  test.skip(!browser, 'It is one of today');
  expect(parseFloat(context.browser()!.version())).toBe(OLDEST[browser!]);
  await page.goto('/');
  expect(await findOverrated(page, browser!)).toEqual([]);
});
