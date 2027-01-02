import {
  expect, grain, heic, jpeg, pdf, png, readPdf, testWithWorker as test, textFile, textOf, TOOLS, withoutHeic, type Looks, type Page, type Site,
} from '@jackofsome/e2e';

const WIDTH = 595;
const RED = '#e0261b';

interface Hands {
  page: Page;
  site: Site;
  looks: Looks;
}

/** What a person does with each tool, up to the finished file. The page is open already, and empty. */
const WORK: Record<string, (hands: Hands) => Promise<void>> = {
  async annotate({ page, site, looks }) {
    await site.drop(png('shot.png', 600, 400));
    await page.getByRole('button', { name: 'Box' }).click();
    await site.drag(page.getByRole('img', { name: 'Image with annotations' }), [100, 100], [300, 200], 600);
    const saved = await looks.picture(await site.download(page.getByRole('button', { name: 'Download' })));
    expect(saved.find(RED)).toBeNear({ x: 100, y: 100, width: 200, height: 100 }, 8);
  },
  async diff({ page }) {
    await page.getByRole('textbox', { name: 'Old version' }).fill('Rent: 500\nPaid');
    await page.getByRole('textbox', { name: 'New version' }).fill('Rent: 550\nPaid');
    await expect(page.getByRole('status')).toHaveText('1 line changed');
  },
  async json({ page, site }) {
    await site.drop(textFile('data.json', '{"a":1}'), page.getByRole('textbox', { name: 'JSON' }));
    await page.getByRole('button', { name: 'Formatted' }).click();
    expect(textOf(await site.download(page.getByRole('button', { name: 'Download' })))).toBe('{\n  "a": 1\n}');
  },
  async 'pdf-compress'({ page, site }) {
    const scan = await pdf('scan.pdf', [{
      text: 'Scanned',
      draw: async (sheet, { doc }) => sheet.drawImage(await doc.embedJpg(jpeg('scan.jpg', 800, 960, grain, { quality: 0.95 }).bytes), { x: 50, y: 100, width: 500, height: 600 }),
    }]);
    await site.drop(scan);
    await page.getByRole('combobox', { name: 'File up to' }).selectOption('kb');
    await page.getByRole('textbox', { name: 'File up to' }).fill('200');
    const saved = await site.download(page.getByRole('button', { name: 'Download' }));
    expect(saved.bytes.length).toBeLessThanOrEqual(200_000);
    expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['Scanned']);
  },
  async 'pdf-pages'({ page, site }) {
    await site.drop([await pdf('a.pdf', ['First']), await pdf('b.pdf', ['Second'])]);
    await page.getByRole('button', { name: 'Rotate: Page 2' }).click();
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    expect((await readPdf(saved)).pages.map(({ text, rotate }) => [text, rotate])).toEqual([['First', 0], ['Second', 90]]);
  },
  async 'pdf-redact'({ page, site }) {
    await site.drop(await pdf('contract.pdf', [{ text: [{ text: 'Maria Petrova', x: 100, y: 100, size: 20 }] }, 'Rent: 500']));
    await site.drag(page.getByRole('region', { name: 'Page 1', exact: true }), [90, 70], [300, 115], WIDTH);
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    await expect(page.getByRole('status')).toContainText('Downloaded and checked');
    expect((await readPdf(saved)).pages.map(({ text }) => text)).toEqual(['', 'Rent: 500']);
  },
  async 'pdf-sign'({ page, site }) {
    await site.drop(await pdf('contract.pdf', ['Contract']));
    await page.getByRole('button', { name: 'Text' }).click();
    await site.clickAt(page.getByRole('region', { name: 'Page 1', exact: true }).locator('[data-tool]'), [120, 300], WIDTH);
    await page.keyboard.type('Дата: 26.12.2026');
    await page.keyboard.press('Escape');
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    expect((await readPdf(saved)).pages[0]!.items.map(({ text }) => text)).toContain('Дата: 26.12.2026');
  },
  async resize({ page, site, looks }) {
    await site.drop(jpeg('photo.jpg', 800, 600, '#c03030'));
    await page.getByRole('textbox', { name: 'Longest side up to' }).fill('400');
    await expect(page.getByRole('listitem')).toContainText('400 × 300');
    const { width, height } = await looks.picture(await site.download(page.getByRole('button', { name: 'Download' })));
    expect([width, height]).toEqual([400, 300]);
  },
};

const headline = (page: Page) => page.getByRole('heading', { level: 1 });

test('after the first visit every tool opens and does its work without a connection', async ({ page, site, host, looks }) => {
  // Eight tools, one after another.
  test.setTimeout(120_000);
  expect(Object.keys(WORK)).toEqual(TOOLS);

  await site.open('/');
  await host.isKept(page);
  host.disconnect();
  await page.reload();
  await expect(headline(page)).toHaveText('Drop a file, get it done');
  for (const [tool, work] of Object.entries(WORK)) {
    await site.open(`/${tool}`);
    await work({ page, site, looks });
  }
});

test('the site is there without a connection in the language that was chosen last', async ({ page, site, host }) => {
  await site.open('/');
  await host.isKept(page);
  await site.chooseLanguage('bg');
  await host.isKept(page, 'bg');
  host.disconnect();
  await page.goto('/json');
  await page.getByRole('textbox').fill('{"a": 1}');
  await expect(page.getByText('Валиден JSON')).toBeVisible();
});

test('what is heavy comes when it is first needed, and stays', async ({ page, site, host, looks }) => {
  // Safari reads such photos by itself.
  await withoutHeic(page);
  const heavy = () => new Set(host.asked.map((name) => /libheif|NotoSans(SC|KR|JP)/.exec(name)?.[0]).filter((name) => name !== undefined));
  const photo = heic('IMG_0001.heic', 64, 48, '#30a050');
  const sign = async () => {
    await site.open('/pdf-sign');
    await site.drop(await pdf('contract.pdf', ['Contract']));
    await page.getByRole('button', { name: 'Text' }).click();
    await site.clickAt(page.getByRole('region', { name: 'Page 1', exact: true }).locator('[data-tool]'), [120, 300], WIDTH);
    await page.keyboard.type('中文');
    await page.keyboard.press('Escape');
    const saved = await site.download(page.getByRole('button', { name: 'Download PDF' }));
    expect((await readPdf(saved)).pages[0]!.items.map(({ text }) => text)).toContain('中文');
  };
  const convert = async () => {
    await site.open('/resize');
    await site.drop(photo);
    await page.getByRole('button', { name: 'PNG', exact: true }).click();
    expect(await looks.picture(await site.download(page.getByRole('button', { name: 'Download' })))).toLookLike('#30a050');
  };
  await site.open('/');
  await host.isKept(page);
  expect(heavy()).toEqual(new Set());
  await sign();
  await convert();
  expect(heavy()).toEqual(new Set(['NotoSansSC', 'libheif']));

  host.disconnect();
  await sign();
  await convert();
});

test('a tool that was kept opens at once on a slow computer too', async ({ page, site, host, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Nobody can make the other browsers slower');
  await site.open('/');
  await host.isKept(page);
  host.disconnect();
  await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // What the page names is then still on its way from the worker when the site asks for it. Nine times out of ten Chromium
  // failed to read that in one way, and the tool said that there was no connection. In another way it does not.
  for (let visit = 0; visit < 3; visit++) {
    await site.open('/pdf-sign');
    await expect(page.locator('.dropzone')).toBeVisible();
  }
});

test('on a connection that is there only by name the site opens after a few seconds', async ({ page, site, host }) => {
  await site.open('/');
  await host.isKept(page);
  host.fallSilent();
  await site.open('/json');
  await page.getByRole('textbox').fill('{"a": 1}');
  await expect(page.getByText('Valid JSON')).toBeVisible();
});

test('the policy of the site holds in the worker too', async ({ page, site, host }) => {
  // One that does what it is told by whoever waits for an answer. It comes with the headers of the real one.
  host.replace(/^service-worker\.js$/, `
    oninstall = () => skipWaiting();
    onactivate = (event) => event.waitUntil(clients.claim());
    onmessage = ({ data, ports: [answer] }) => answer && fetch(data, { mode: 'no-cors' }).then(() => answer.postMessage('came'), () => answer.postMessage('did not come'));`);
  await site.open('/');
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated');
  const ask = (address: string) =>
    page.evaluate((address) => {
      const { port1, port2 } = new MessageChannel();
      navigator.serviceWorker.controller!.postMessage(address, [port2]);
      return new Promise((resolve) => (port1.onmessage = ({ data }) => resolve(data)));
    }, address);
  expect(await ask(`${host.url}robots.txt?here`)).toBe('came');
  // The same host by its other name, which makes it another site.
  expect(await ask(`${host.url.replace('127.0.0.1', 'localhost')}robots.txt?elsewhere`)).toBe('did not come');
  expect(host.asked.filter((name) => name === 'robots.txt')).toHaveLength(1);
});
